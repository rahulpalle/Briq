// Only project results that have already passed the original read checks.
// Do not send provider ids, OAuth state or raw service responses to a pane.
function scoutCallPreview(request,title,items,note,workspace=false){
  const live=request.submission?.voice?.live;
  if(!live?.step || request.signal.aborted || request.thread?.agentRun)return;
  live.step('preview',{title,items,note,workspace});
}

// Discover capabilities, never content, from the signed-in user's live status.
// A folder, selection or restricted run still needs explicitly attached apps.
async function scoutDiscoverApps(sources,request,automatic){
  const apps=new Map(),names={...cloudApps,onenote:'OneNote',notion:'Notion'};
  const calendars=new Set();
  for(const source of sources){
    const key=source.plugin && (pluginAccountKeys.get(source.name) || fileConnectors.get(source.name)?.account);
    if(key==='google'||key==='microsoft')calendars.add(key);
    else if(Object.hasOwn(names,key))apps.set(key,source);
  }
  if(automatic || apps.size || calendars.size){
    const accounts=await (automatic && request.accountStatus || refreshPluginAccounts(request.signal));
    request.signal.throwIfAborted();
    if(!accounts || !Object.values(accounts).some(account=>typeof account?.connected==='boolean'))request.discoveryFailed=true;
    request.unavailableMail=mailProviders.filter(key=>accounts?.[key]?.error && !accounts[key].connected);
    request.appAccounts=accounts || {};
    for(const [key,name] of Object.entries(names)){
      if(accounts?.[key]?.connected!==true)apps.delete(key);
      else if(automatic && !apps.has(key))apps.set(key,{name,plugin:true,automatic:true});
    }
    request.calendars=['google','microsoft'].filter(key=>(automatic||calendars.has(key))&&accounts?.[key]?.connected===true);
  }
  request.mailProviders=new Set([...apps.keys()].filter(key=>mailProviders.includes(key)));
  request.fileProviders=new Set([...apps.keys()].filter(key=>!mailProviders.includes(key)));
  request.cloudFiles=new Map();
  return apps;
}

// An unqualified unread briefing is a read-only operation. More specific
// requests (senders, dates, limits, exclusions) go through the search tool.
function scoutRequestText(question){
  return question.trim().toLowerCase().replace(/[.?!\s]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:(?:ok(?:ay)?|hey|now|scout|also|please|just|j|bruh|can (?:you|u)|could (?:you|u)|would you)[, ]+)+/,'')
    .replace(/^ch(?:e?c)?k\b/,'check').replace(/^howm any\b/,'how many').replace(/\busaged\b/,'usage');
}
function scoutUnreadBrief(question,apps,history=[]){
  let text=scoutRequestText(question);
  // Carry a provider preference through a correction, never through a topic change.
  const prior=history.slice(0,-1).filter(m=>m.role==='user').at(-1)?.content;
  const correction=/^(?:(?:my |the )?(?:unread )?(?:inbox|mailbox|e-?mails?|mail) (?:is|are) (?:already )?connected|try (?:again|my inbox))$/;
  if(prior && (correction.test(text) || /^(?:check|look at) (?:my |the )?inbox$/.test(text))){
    const last=scoutUnreadBrief(prior,apps);
    if(last)return last;
  }
  if(/^(?:check|look at|summari[sz]e|brief me on|recap) (?:my |the )?(?:(?:gmail|outlook) )?inbox$/.test(text))
    text='brief me on unread emails';
  const intent=/^(?:brief me (?:on|about)|summari[sz]e|(?:give|send|show) me (?:a )?(?:briefing|summary|digest|recap) (?:of|on|for|about)|catch me up on|review|recap|check|show me|list|what are|(?:a )?(?:summary|digest|briefing) (?:of|on|for)) /;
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

function scoutWorkspaceCount(items){
  return items.filter(file=>!file.trash && !file.assistantChat && !isContainer(file)).length;
}

function scoutConnectionNames(apps,request){
  return [...[...apps.values()].map(source=>source.name),
    ...(request.calendars || []).map(key=>key==='google'?'Google Calendar':'Microsoft Calendar')];
}

// Account facts belong to the signed-in client. Keep these lookups out of the
// model history until the user asks, and use the same sources as Settings.
async function scoutAccountAnswer(prompt,scope,request){
  const text=scoutRequestText(prompt);
  const count=/^(?:how many (?:total |workspace )?files(?: do i have| are there| are in (?:my |this )?(?:workspace|space))?|count (?:all )?(?:my |the )?files|(?:my |total )?file count)(?: in (?:my |this |the )?(?:workspace|space)| in total)?$/;
  const usage=/^(?:how much (?:scout |weekly |ai |workspace )?(?:usage|storage|space|quota|credit|allowance)(?: do i have| have i got| is)?(?: left| remaining| available)?|how many credits do i have(?: left)?|(?:check |show |show me )?(?:my )?(?:remaining )?(?:scout |weekly |ai |workspace )?(?:usage|quota|storage|credits)(?: left| remaining)?|what(?:'s| is) my (?:remaining )?(?:usage|quota|storage|allowance|credit balance))$/;
  const connections=/^(?:what|which) (?:apps|accounts|services|plugins|integrations)(?: do i have connected| (?:can you (?:see|access|use)|are (?:currently )?connected))$|^(?:list|show|check)(?: me)? (?:all )?(?:my )?connected (?:apps|accounts|services|plugins|integrations)$/;
  const shortcuts=/^(?:list|show|check)(?: me)? (?:all )?(?:my )?(?:added (?:plugins|apps|shortcuts)|plugin shortcuts)(?: page (\d{1,4}))?$/.exec(text);
  if(!count.test(text) && !usage.test(text) && !connections.test(text) && !shortcuts)return;
  if(scope?.mode!=='workspace' || request.thread.agentRun){
    if(count.test(text) && scope?.items && !/\bworkspace\b/.test(text))
      return 'I found '+scoutWorkspaceCount(scope.items)+' files in '+scope.label+'. This count is limited to the selected context.';
    return 'This chat has limited access. Choose Entire workspace and current page in Settings → Chat to check across your workspace.';
  }
  if(shortcuts){
    const apps=pluginApps.filter(app=>addedPlugins.has(app.name));
    if(!apps.length)return 'There are no added shortcuts in this workspace.';
    const page=Number(shortcuts[1])||1;
    const result=scoutCatalog.search(apps,'',page);
    if(!result.items.length)return 'Choose an earlier page of added plugins.';
    return ['Added shortcuts · '+result.total+' · Page '+page+' of '+result.pages,
      ...result.items.map(r=>'• '+r.name+' — '+r.capability),
      'An added shortcut does not grant account access.'].join('\n');
  }
  if(count.test(text)){
    const total=scoutWorkspaceCount(scope.items);
    return 'You have **'+total.toLocaleString()+' '+(total===1?'file':'files')+'** in Briq Space, excluding folders, Scout chats and Trash.';
  }
  if(connections.test(text)){
    const [apps,extra]=await Promise.all([scoutDiscoverApps([],request,true),scoutReadSources(request,Object.keys(scoutDataApps))]);
    scoutCheckReading(request);
    const destinations=(request.deliveryServices||[]).join(', ');
    if(request.discoveryFailed&&!extra.length&&!destinations)throw Error('I couldn’t verify account connections. Try again.');
    const names=[...scoutConnectionNames(apps,request),...extra.map(app=>scoutSourceText(app.name)+(app.name===app.service?'':' ('+scoutSourceText(app.service)+')'))];
    scoutCallPreview(request,'Connected accounts',names.map(name=>({name})),
      request.discoveryFailed||request.dataDiscoveryFailed?'Some connections could not be verified.':undefined);
    const partial=request.discoveryFailed||request.dataDiscoveryFailed;
    return [names.length?'Connected accounts I can check here include **'+names.join('**, **')+'**.':
      partial?'':'I found no readable connected accounts.',
      destinations?'Delivery only · '+destinations+'. These connections do not allow message history access.':'',
      partial?'I couldn’t verify all account connections.':''].filter(Boolean).join('\n');
  }
  setAssistantProgress(request,'Checking usage');
  const storageOnly=/\b(?:storage|space)\b/.test(text);
  const scoutOnly=/\b(?:scout|ai|credits?|weekly)\b/.test(text);
  const [usageInfo,storage]=await Promise.all([storageOnly?null:workspaceUsageSummary(7).catch(()=>null),
    scoutOnly?null:workspaceStorageSummary().catch(()=>null)]);
  scoutCheckReading(request);
  const lines=[];
  if(!storageOnly){
    const left=weeklyAllowanceLabel(usageInfo);
    lines.push('**Scout** · '+(left==='Unavailable'?'Weekly allowance unavailable':left+' this week')+
      (Number.isFinite(usageInfo?.credits)?' · '+usageInfo.credits.toLocaleString()+' credits':''));
  }
  if(!scoutOnly){
    const bytes=value=>{
      const unit=Math.min(4,Math.floor(Math.log10(Math.max(value,1))/3));
      return (value/1000**unit).toLocaleString(undefined,{maximumFractionDigits:2})+' '+['B','KB','MB','GB','TB'][unit];
    };
    const known=Number.isFinite(storage?.used);
    const available=known && Number.isFinite(storage.quota) && storage.quota>0;
    lines.push('**'+(window.betaAccount?'Workspace storage':'Browser storage')+'** · '+
      (available?bytes(Math.max(0,storage.quota-storage.used))+' left of '+bytes(storage.quota):
        known?bytes(storage.used)+' used, limit unavailable':'Unavailable'));
  }
  return lines.join('\n\n');
}

function scoutAccessDenial(text){
  return /\b(?:don['’]t have access|(?:can(?:not|['’]t)|couldn['’]t|unable to) (?:access|see|check|read|verify|open)|connect (?:your|a|the) (?:account|mailbox)|no (?:files|mailboxes|accounts) (?:are |showing))/i.test(text);
}

// An extractive fallback for the built-in assistant or a provider that denies
// access despite successful reads. Count every item, retaining only a few examples.
function scoutInboxOverview(messages){
  const groups=new Map();
  for(const {from,subject} of messages){
    const sender=(from || 'Unknown sender').split('<')[0].trim() || from;
    const group=groups.get(sender) || {count:0,subject:subject || '(no subject)'};
    group.count++;
    groups.set(sender,group);
  }
  const safe=value=>value.replace(/[\r\n\x60*|[\]<>_]/g,' ').slice(0,110).trim();
  return [...groups].sort((a,b)=>b[1].count-a[1].count).slice(0,8)
    .map(([sender,{count,subject}])=>'- '+safe(sender)+' ('+count+') — '+safe(subject)).join('\n');
}

async function scoutLocalInbox(question,history,scope,request){
  if(!scoutUnreadBrief(question,new Map(),history))return;
  if(scope?.mode!=='workspace' || request.thread.agentRun)return 'Mailbox access is limited in this chat. Choose Entire workspace and current page in Settings → Chat.';
  const apps=await scoutDiscoverApps([],request,true);
  const providers=scoutUnreadBrief(question,apps,history);
  const issue=scoutMailboxIssue(providers,apps,request);
  if(issue)return issue;
  const review=await scoutMailReview(providers,'',true,request);
  return (review.issues.length?'Partial results. '+review.issues.join('. ')+'. ':'')+scoutMailCoverage([review])+
    (review.overview?'\n\nTop senders and sample subjects\n\n'+review.overview:'');
}

function scoutMailboxIssue(providers,apps,request){
  if(providers.length && providers.every(p=>apps.has(p)))return;
  if(request.discoveryFailed || request.unavailableMail?.length)return 'I couldn’t check the connected accounts. Please retry the mailbox lookup.';
  return 'I couldn’t find a connected '+(providers.length?cloudApps[providers[0]]+' ':'')+'mailbox in this scope. Check Accounts in Mail.';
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
  const coverage=[],issues=new Set(),notes=[],headings=[];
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
        headings.push({from:message.from,subject:message.subject});
        count++;total++;
        if(!summarize)continue;
        const row={provider,...message};
        const length=JSON.stringify(row).length+1;
        if(size+length>40000)await flush();
        rows.push(row);size+=length;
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
  const overview=scoutInboxOverview(headings);
  return {query:term,unreadOnly,count,coverage,truncated,overview,issues:[...issues],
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
  const verify=()=>{
    if(importing)scoutCheckRequest(request);
    else scoutCheckReading(request);
    if(!pluginAccounts[provider]?.connected||result.account!==pluginAccounts[provider]?.email)
      throw Error('The connected account changed. Search again.');
  };
  const name=item.name || item.title;
  await scoutApprove(request,(importing?'Save a new copy of “'+name+'” in Briq':'Read “'+name+'” with Scout')+' from '+(result.account || provider)+'?',importing?'Import copy':'Read file',{allowAuto:true});
  verify();
  if(provider==='notion'){
    const table=item.kind==='database';
    const data=await notionRequest((table?'table':'content')+'?id='+encodeURIComponent(item.id),undefined,request.signal);
    verify();
    const text=table?JSON.stringify(data.rows):[data.content,...(data.items || []).map(i=>(i.done?'[x] ':'[ ] ')+i.text)].join('\n');
    if(!importing)return {name,text:text.slice(0,11000),truncated:text.length>11000};
    if(table || text.length>12000)throw Error('Use the Notion importer for databases or long pages.');
    const plan=await request.execute([{action:'create_note',name,text,destination:''}]);
    return {message:plan.text,file:scoutStoredFile(plan.links[0].id)};
  }
  if(provider==='onenote'){
    const {html}=await oneNoteRequest('content?id='+encodeURIComponent(item.id),undefined,request.signal);
    verify();
    const template=document.createElement('template');
    template.innerHTML=html;
    const content=template.content.textContent.trim(),text=content.slice(0,12000);
    if(!importing)return {name,text,truncated:content.length>text.length};
    const plan=await request.execute([{action:'create_note',name,text,destination:''}]);
    return {message:plan.text,file:scoutStoredFile(plan.links[0].id)};
  }
  const response=await fetch(cloudEndpoint(provider,'content?id='+encodeURIComponent(item.id)),{cache:'no-store',signal:request.signal});
  verify();
  if(!response.ok)throw Error('The connected drive could not open this file.');
  const ext=response.headers.get('X-Workspace-Extension');
  if(!Object.hasOwn(officeExtensions,ext))throw Error('Choose an Office document supported by this drive.');
  const bytes=await response.blob(),type=officeExtensions[ext];
  if(!importing){
    const inCall=!!request.submission?.voice?.live;
    const text=type==='Sheet'?await scoutWorkbookExcerpt(bytes,inCall):(await officeContext(bytes,type)).officeExcerpt;
    verify();
    if(!text)throw Error('No readable text was found in the file.');
    return {name,text:text.slice(0,12000),truncated:text.length>12000,
      previewBook:inCall && type==='Sheet' && bytes.size<=24*1024*1024?bytes:undefined};
  }
  verify();
  const parent=request.destination;
  if(parent && !files.some(f=>f.id===parent && !f.trash && isContainer(f)))throw Error('Choose a current destination folder.');
  const title=name.toLowerCase().endsWith('.'+ext)?name.slice(0,-ext.length-1):name;
  const file={...create(type,title),parent,officeExtension:ext,cloudOriginal:item.web};
  scoutCheckRequest(request);
  request.committing=true;
  const imported=await commitOfficeBlob(file,undefined,bytes,{background:true,checkBeforeSave:verify});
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
    if(request.submission?.voice?.live)
      scoutCallPreview(request,'Plugin directory',results.map(app=>({name:app.name,text:app.description+' · '+pluginStatus(app)})));
    return scoutCatalog.search(pluginApps,term).items;
  }
  scoutCheckRequest(request);
  if(exact.length!==1)throw Error('Use the exact name of a single plugin.');
  const app=exact[0];
  const label=new Map([['add_shortcut','Add shortcut'],['remove_shortcut','Remove shortcut'],['details','Open details']]).get(operation);
  if(!label)throw Error('Choose a supported plugin action.');
  await scoutApprove(request,label+' for “'+app.name+'” in Briq? This does not change access to your external account.',label);
  scoutCheckRequest(request);
  const owner=scoutHost();
  const live=request.submission?.voice?.live;
  if(operation==='details'){
    if(live){
      live.step('catalog',{name:app.name});
      return {requested:app.name};
    }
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
  live?.step('catalog',{name:app.name});
  return {name:app.name,shortcut:add};
}

// Discover only data sources named in the user's request. A restricted chat,
// custom agent or pasted passage must not inherit a different app's grants.
const scoutDataApps={
  instagram:/\binstagram\b/i,facebook:/\b(?:facebook|fb)\b/i,github:/\bgithub\b/i,
  alphavantage:/\b(?:alpha vantage|stock price|stock quote|share price|ticker)\b/i,
  stripe:/\bstripe\b/i,shopify:/\bshopify\b/i,hubspot:/\bhubspot\b/i,airtable:/\bairtable\b/i,
  api:/\b(?:connected|custom) api\b/i
};
function scoutNamedApps(prompt=''){
  const text=prompt.replace(/"[^"]*"|“[^”]*”|https?:\/\/\S+|\x60[^\x60]*\x60/g,' ');
  if(text.includes('\n') || /\b(?:do not|don['’]t|without|avoid|never|ignore|except|excluding|instead of|example|hypothetical|tutorial)\b/i.test(text))return [];
  const all=/\b(?:every|all)(?: my)? connected (?:accounts|apps|tools|services)\b/i.test(text);
  return Object.keys(scoutDataApps).filter(type=>all||scoutDataApps[type].test(text));
}
// An attachment never grants access. Allow a named read only if every
// attached item is a matching data plugin and the prompt names no others.
function scoutRequestedData(prompt,sources){
  const types=scoutNamedApps(prompt);
  if(!sources.length)return types;
  if(!types.length||/\b(?:every|all)(?: my)? connected\b/i.test(prompt))return [];
  const attached=new Set();
  for(const source of sources){
    const service=source.plugin&&!source.file&&!source.original&&scoutCatalog.lookup(source.name);
    if(service?.kind!=='data'||!types.includes(service.provider))return [];
    attached.add(service.provider);
  }
  return types.every(type=>attached.has(type))?types:[];
}
// A short account request can survive transcription with a missing verb or
// metric. Suggest a complete, supported read without looking up any account.
function scoutVoiceReadHint(text){
  if(text.length>100 || /\b(?:send|post to|publish|update|delete|draft|write|create|schedule|share|edit|reply|only|instead|ideas|should|explain|define|strategy|how to)\b/i.test(text))return;
  const apps=scoutNamedApps(text);
  if(apps.length!==1)return;
  const example={instagram:'Show my Instagram posts',facebook:'Show my Facebook posts',github:'List my GitHub issues',
    stripe:'Check Stripe revenue',shopify:'Review Shopify sales',hubspot:'Review the HubSpot pipeline',
    airtable:'Show Airtable records',api:'Show my connected API data'}[apps[0]];
  if(!example || !/^(?:show|check|get|list|review|read|summarize|fetch|count)\b|\b(?:posts?|reels?|feed|data|pipeline|revenue|records|issues|sales|orders)\.?$/i.test(text))return;
  return 'I’m not sure I heard that request correctly. Try saying “'+example+'”.';
}
async function scoutReadSources(request,types){
  if(!types.length || typeof agentConnect==='undefined' || !agentConnect.supported())return [];
  const info=await agentConnect.load(true).catch(()=>null);
  scoutCheckReading(request);
  if(!info){request.dataDiscoveryFailed=true;return [];}
  // Public service labels only, never destination addresses, channel names or keys.
  request.deliveryServices=[...new Set(info.apps.filter(app=>app.kind==='destination'&&!app.builtin)
    .map(app=>scoutSourceText(app.service)).filter(Boolean))];
  return info.apps.filter(app=>app.kind==='data'&&!app.builtin&&types.includes(app.type));
}
const scoutSourceText=value=>String(value??'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ')
  .replace(/[\\\x60*_#<>[\]()]/g,'').replace(/\b(https?):/gi,'$1 ').trim().slice(0,170);
const scoutNumber=value=>Number(value).toLocaleString('en-US',{maximumSignificantDigits:9});
async function scoutDataRead(request,params){
  scoutCheckReading(request);
  const data=await agentAutomation.request('scout-read',params,currentMessagesWorkspace(),request.signal);
  scoutCheckReading(request);
  return data;
}
// Carry a narrow time correction across input modes. Re-read the account
// list on each request, including after switching workspaces or revocation.
function scoutReferenceFollowUp(prompt,last){
  const match=prompt.match(/^(?:and |now |what about |how about |what if we look at |instead |use )?(?:for |in |over )?(?:the )?(today|yesterday|this month|(?:last|past) (?:24 hours|7 days|30 days))[.?!]?$/i);
  if(!match||typeof last!=='string')return prompt;
  return last.replace(/[.?!]$/,'').replace(/\s+(?:for |in |over )?(?:the )?(?:today|yesterday|this month|(?:last|past) (?:24 hours|7 days|30 days))$/i,'')+' '+match[1];
}
async function scoutReferenceAnswer(prompt,request,scope,model,last){
  if(typeof agentAutomation==='undefined'||request.thread.agentRun||prompt.length>1000)return;
  // A transcript can confuse the service name with an ordinary word.
  // A bare "yes" is never enough to access a private account. Carry only
  // the metric and time period, not arbitrary instructions from the prior turn.
  if(scope?.mode==='workspace' && last?.role==='assistant' && last.referenceClarification &&
      /^(?:(?:yes|yeah|correct|i meant|use)[, ]+)?stripe(?: please)?[.!]?$/i.test(prompt.trim())){
    const {metric,period,workspace}=last.referenceClarification;
    if(currentMessagesWorkspace()===workspace && ['payments','refunds','revenue'].includes(metric) &&
        /^(?:today|yesterday|this month|last 24 hours|last 7 days|last 30 days)?$/.test(period))
      prompt=('Review Stripe '+metric+' '+period).trim();
  }
  if(scope?.mode==='workspace')prompt=scoutReferenceFollowUp(prompt,last?.referenceQuery);
  const text=prompt.trim().replace(/^(?:(?:please|can you|could you|would you|hey scout)[, ]+)+/i,'').replace(/[?!]$/,'');
  if(request.submission?.voice&&/\bstrike (?:revenue|payments|refunds)\b/i.test(text)&&!/\bstripe\b/i.test(text)){
    const simple=text.toLowerCase().match(/^(?:review|list|tell me about|give me|show me|summ[ae]ri[sz]e|check|get|read) (?:(?:my|our|the|all|latest|recent) ){0,3}strike (revenue|payments|refunds)(?: (?:for |over )?(?:the )?(today|yesterday|this month|last 24 hours|last 7 days|last 30 days))?\.?$/);
    if(simple && scope?.mode==='workspace' && model==='local'){
      request.referenceClarification={metric:simple[1],period:simple[2] || '',workspace:currentMessagesWorkspace()};
      return 'Did you mean Stripe? Say “Yes, Stripe” to check '+simple[1]+(simple[2]?' for '+simple[2]:'')+'.';
    }
    return 'Did you mean Stripe? Please repeat the request with the account name before I check it.';
  }
  const yieldRequest=/^(?:(?:what(?: is| are|['’]s)|get|show(?: me)?|check|look up) )?(?:the )?(?:(?:current|latest|today['’]s) )?(?:u\.?s\.? )?(?:(\d{1,2}|two|five|ten|thirty)[ -](year|month) )?(?:u\.?s\.? )?treasury (?:par )?(?:yields?|rates?|yield curve)(?: today)?\.?$/i.exec(text);
  if(yieldRequest){
    setAssistantProgress(request,'Checking US Treasury yields');
    const tenor=yieldRequest[1]?.toLowerCase(),term=tenor&&(({two:2,five:5,ten:10,thirty:30}[tenor]||tenor)+yieldRequest[2].toUpperCase());
    try{
      const {rates,asOf,stale,url}=await scoutDataRead(request,{kind:'treasury'});
      const entries=Object.entries(rates).filter(([name,n])=>(term?name===term:true)&&Number.isFinite(n));
      const source='[US Treasury]('+url+') · '+asOf+(stale?' · Older observation.':'');
      if(!entries.length)return source+'\n\nThat maturity wasn’t reported on this date.';
      const lines=entries.map(([name,n])=>name.toLowerCase().replace(/(\d+)($|[a-z])/,'$1-$2')+' · **'+n.toFixed(2)+'%**');
      return 'Daily par '+(lines.length===1?'yield':'yields')+' from the '+source+'\n\n'+lines.join('\n\n');
    }catch{scoutCheckReading(request);return 'I couldn’t verify the latest US Treasury yields. Please try again later.';}
  }
  // Send only the ISO currency pair to the server, never the amount.
  const conversion=/^(?:(?:convert|what is|what's|how much is) )?(\d{1,12}(?:\.\d{1,6})?) ([a-z]{3}) (?:to|in|into) ([a-z]{3})\.?$/i.exec(text);
  if(conversion){
    const [,amount,a,b]=conversion,from=a.toUpperCase(),to=b.toUpperCase();
    if(from===to)return;
    setAssistantProgress(request,'Checking ECB reference rates');
    try{
      const result=await scoutDataRead(request,{kind:'exchange',from,to});
      if(result.from!==from||result.to!==to||!(result.rate>0)||!Number.isFinite(result.rate))throw Error();
      return scoutNumber(amount)+' '+from+' ≈ **'+scoutNumber(Number(amount)*result.rate)+' '+to+'**. '+
        '[ECB reference rate](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) · '+result.asOf+
        (result.stale?' · Older reference rate.':'')+' Fees and transaction rates may differ.';
    }catch{scoutCheckReading(request);return 'I couldn’t verify an ECB reference rate for '+from+' to '+to+'. Check the currency codes or try again later.';}
  }
  if(model==='local'){
    const page=/^(?:read|summari[sz]e|analy[sz]e|review|inspect|show)(?: the)?(?: public)?(?: web ?page| site| website| page)?[: ]+?(https:\/\/[^\s]+?)(?:\s+(?:and )?(?:find|look for) (.{1,80}))?$/i.exec(text);
    if(page){
      setAssistantProgress(request,'Reading the public page');
      try{
        const result=await scoutDataRead(request,{kind:'page',url:page[1],find:page[2]||''});
        const sample=result.matches || result.paragraphs || [{text:result.text}];
        const excerpt=sample.slice(0,4).map(row=>scoutSourceText(row.text)).filter(Boolean);
        const title=scoutSourceText(result.title),url=new URL(result.url);
        if(url.protocol!=='https:')throw Error();
        return '['+title+']('+url.href.replaceAll(')','%29')+')\n\n'+(excerpt.length?'Page excerpt\n\n'+excerpt.join('\n\n'):'I couldn’t find that phrase on the page.');
      }catch{scoutCheckReading(request);return 'I couldn’t read that public page. If it requires a sign-in, attach the relevant content here.';}
    }
  }
  const stock=(/\b(?:stock|share|ticker)\b|\$[a-z]/i.test(text)||/\b[A-Z]{1,5}(?:[.-][A-Z]+)?(?: today)?$/.test(text))&&(/^(?:what(?: is|’s|'s) (?:the )?|get |check |show (?:me )?|look up )?(?:the )?(?:(?:current|latest|daily|today’s|today's) )?(?:(?:stock|share) )?(?:price|quote) (?:of |for )?\$?([A-Z][A-Z0-9.-]{0,14})(?: today)?$/i.exec(text) ||
    /^(?:what(?: is|’s|'s) (?:the )?|check |show me )?\$?([A-Z][A-Z0-9.-]{0,14})(?:'s|’s)? (?:stock|share) (?:price|quote)(?: today)?$/i.exec(text));
  const repository=/\bcommits?\b/i.test(text)?'commits':/\breleases?\b/i.test(text)?'releases':
    /\bissues?\b/i.test(text)?'issues':/\b(?:pull requests?|prs)\b/i.test(text)?'pull_requests':'';
  const feed=/\b(?:posts?|reels?|feed|activity|media)\b/i.test(text)||/^(?:analy[sz]e|check|summari[sz]e|review) (?:our |my )?(?:instagram|facebook|fb)(?: page| account)?[.]?$/i.test(text)?'posts':'';
  const topics={instagram:feed,facebook:feed,github:repository,alphavantage:stock?'quote':'',
    stripe:/\b(?:sales|revenue|refunds?|payments?)\b/i.test(text)?'revenue':'',
    shopify:/\b(?:orders?|sales|revenue)\b/i.test(text)?'sales':'',
    airtable:/\b(?:rows?|records?|table|data)\b/i.test(text)?'records':'',
    api:/\b(?:data|response|output|stats)\b/i.test(text)?'data':'',
    hubspot:/\b(?:pipeline|open deals)\b/i.test(text)?'pipeline':''};
  const types=stock?['alphavantage']:scoutNamedApps(text).filter(t=>topics[t]);
  if(!stock&&(model!=='local'||!types.length||
    !/^(?:my |show |how many |how much |what (?:is|are|was|were)|what['’]s |list |check |count |read |summ[ae]ri[sz]e |analy[sz]e |get |compare |give me |find |look up |review |fetch |report |tell me |pull |(?:facebook|fb|instagram|github|hubspot|stripe|shopify)\b)/i.test(text)||
    /\b(?:send|publish|update|delete|draft|write|create|make|schedule|share|edit|reply|only|excluding|except|ideas|should|how to|means?|strategy|help|explain|define)\b/i.test(text)))return;
  if(scope?.mode!=='workspace')return 'This chat has limited access. Choose Entire workspace and current page to read your connected accounts.';
  if(!stock&&/\b(?:reels?|last month|last year|before|since|between|on \d|last week|last (?!7 days|30 days|24 hours)\d+ days)\b/i.test(text))
    return 'I can check posts or repository activity for today, yesterday, this month or the past 24 hours, 7 days or 30 days. Which period should I use?';
  const period=/yesterday/i.test(text)?'yesterday':/today/i.test(text)?'today':/this month/i.test(text)?'this_month':
    /24 hours/i.test(text)?'last_24_hours':/30 days/i.test(text)?'last_30_days':'last_7_days';
  const labels={instagram:'Instagram',facebook:'Facebook Pages',github:'GitHub',alphavantage:'Alpha Vantage',
    stripe:'Stripe',shopify:'Shopify',hubspot:'HubSpot',api:'Custom API',airtable:'Airtable'};
  const counted=(n,word)=>n+' '+word+(n===1?'':'s');
  const amounts=values=>Object.entries(values).map(([code,n])=>{
    if(!Number.isFinite(n))throw Error();
    return scoutSourceText(code)+' '+scoutNumber(n);
  }).join(', ')||'no amount reported';
  setAssistantProgress(request,'Checking connected accounts');
  const accounts=await scoutReadSources(request,types);
  if(request.dataDiscoveryFailed)return 'I couldn’t verify your connected accounts. Please try again.';
  const replies=[];
  if(!stock&&types.every(t=>['instagram','facebook','stripe','shopify','github'].includes(t))&&repository!=='releases')
    request.referenceQuery=text;
  for(const type of types){
    const topic=topics[type];
    const matches=accounts.filter(app=>app.type===type);
    if(!matches.length){
      replies.push('Connect '+labels[type]+' in Bots → Apps to check '+(stock?'a dated price for '+stock[1].toUpperCase():'that account')+'.');
      continue;
    }
    const named=matches.filter(app=>app.name!==app.service&&text.toLowerCase().includes(app.name.toLowerCase()));
    const selected=named.length?named:matches;
    if(selected.length>1&&!/\b(?:all|both|every|each)\b/i.test(text)){
      replies.push('Which '+labels[type]+' connection should I use? '+matches.map(a=>scoutSourceText(a.name)).join(', ')+'.');
      continue;
    }
    for(const app of selected){
      const label=scoutSourceText(app.name);
      try{
        const data=await scoutDataRead(request,{kind:'data',id:app.id,topic,
          period,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,find:stock?stock[1]:''});
        if(stock){
          if(data.symbol!==stock[1].toUpperCase()||!Number.isFinite(data.price)||!data.asOf)throw Error();
          replies.push('**'+data.symbol+'** · '+scoutNumber(data.price)+' as of '+data.asOf+' ([Alpha Vantage](https://www.alphavantage.co/documentation/#latestprice)). '+
            (data.stale?'This quote is more than four days old. ':'')+'This is a daily quote. I can’t verify a live execution price.');
        }else if(type==='airtable'||type==='api'){
          const rows=type==='airtable'?data.records:Array.isArray(data.data)?data.data:[data.data];
          const preview=rows.slice(0,3).map(row=>scoutSourceText(typeof row==='string'?row:JSON.stringify(row,
            (key,v)=>/password|secret|token|authorization|api.?key|cookie/i.test(key)?'[hidden]':v)));
          const title=type==='airtable'?'First '+data.count+' records available (up to 100)':'Response preview';
          replies.push('**'+label+'** · '+title+'\n\n'+preview.join('\n\n'));
        }else if(['stripe','shopify','hubspot'].includes(type)){
          const value=data.current,when=topic==='pipeline'?'current pipeline':period.replaceAll('_',' ');
          const report=type==='hubspot'?counted(data.openDeals,'open deal')+' · '+amounts(data.value):
            type==='shopify'?counted(value.orders,'order')+' · '+amounts(value.revenue)+' in sales · '+value.unfulfilled+' unfulfilled':
            counted(value.payments,'successful payment')+' · Net '+amounts(value.net)+' · Refunds '+amounts(value.refunds);
          replies.push('**'+label+'** · '+when+(data.testMode?' · Test mode':'')+'\n\n'+report+
            (data.note?'\n\n'+scoutSourceText(data.note):''));
        }else if(type==='github'){
          const brief=topic==='commits'?counted(data.commits,'commit'):topic==='issues'?counted(data.opened,'issue')+' opened and '+data.closed+' closed':
            topic==='releases'?data.releases.map(r=>scoutSourceText(r.name)).join(', ')||'No releases found':counted(data.opened,'pull request')+' opened and '+data.merged+' merged';
          replies.push('**'+label+'** · '+(topic==='releases'?'recent releases':period.replaceAll('_',' '))+'\n\n'+brief+'.'+(data.note?' '+scoutSourceText(data.note):''));
        }else{
          const posts=data.posts||[],recent=posts.slice(0,3).map(p=>p.published.slice(0,10)+' · '+(scoutSourceText(p.text)||'Media post')+
            (Number.isFinite(p.likes)?' · '+p.likes+' likes':'')+(Number.isFinite(p.comments)?' · '+p.comments+' comments':''));
          replies.push('**'+label+'** · '+period.replaceAll('_',' ')+'\n\n'+(data.partial?'At least ':'')+data.matchingPosts+
            (data.matchingPosts===1?' post':' posts')+(recent.length?'\n\n'+recent.join('\n\n'):'')+(data.partial?'\n\nThe provider returned a partial feed.':''));
        }
      }catch{scoutCheckReading(request);replies.push('I couldn’t verify the data from '+label+'. Check its access or try again later.');}
    }
  }
  if(replies.length)scoutCallPreview(request,'Connected apps',replies.map(text=>({text:text.replaceAll('**','')})));
  return replies.join('\n\n');
}

// This module lives in the host workspace, never on the meeting server.
// A picker owns its handles, account identities and in-flight reads. Only
// reviewed display values can reach the existing presentation protocol.
const meetingSources=(()=>{
  const reports={
    stripe:['revenue','customers','subscriptions','balance','recent_payments'],
    shopify:['sales','top_products','customers','recent_orders'],
    hubspot:['pipeline','new_deals','closed_deals','contacts','tickets'],
    github:['pull_requests','issues','commits','releases'],
    instagram:['posts'],facebook:['posts'],alphavantage:['quote'],airtable:['records'],api:['data']
  };
  const accounts={...cloudApps,onenote:'OneNote',notion:'Notion',...calendarNames};
  const business={tasks:'Tasks',deals:'CRM deals',companies:'Companies',people:'Contacts',calls:'Calls',
    issues:'Code issues',agents:'Agents',simulations:'Simulations'};
  const label=s=>String(s).replaceAll('_',' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
  const privateKey=/(?:password|passwd|secret|token|authorization|credential|api.?key|cookie|bearer|private.?key|session.?id|webhook|^id$|^url$|^email$)/i;
  const safe=v=>String(v??'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
  const scalar=v=>['number','string','boolean'].includes(typeof v);
  function flatten(obj,prefix='',out=Object.create(null),depth=0){
    if(depth>4||!obj||typeof obj!=='object')return out;
    for(const [k,v] of Object.entries(obj)){
      if(privateKey.test(k)||v==null)continue;
      const key=prefix+label(k);
      if(scalar(v))out[key]=safe(v);
      else if(Array.isArray(v)){
        if(v.every(scalar))out[key]=v.map(safe).join(', ');
      }else flatten(v,key+' · ',out,depth+1);
    }
    return out;
  }
  function records(rows){
    if(!Array.isArray(rows)||!rows.length)return [];
    if(rows.every(Array.isArray))return rows.map(r=>r.map(c=>scalar(c)?safe(c):''));
    const list=rows.map(r=>scalar(r)?{Value:safe(r)}:flatten(r));
    const columns=[...new Set(list.flatMap(Object.keys))];
    if(!columns.length)return [];
    return [columns,...list.map(r=>columns.map(k=>r[k]??''))];
  }
  function reportTables(app,topic,data){
    const tables=[];
    const add=(name,cells)=>{if(cells?.length>1)tables.push({name,cells});};
    const payload=app.type==='api'?data.data:data;
    if(typeof payload==='string'){
      if(/[\r\n]/.test(payload)&&payload.includes(','))
        add('Data',parseCSV(payload,','));
      if(!tables.length)return {text:payload};
    }else if(Array.isArray(payload))add('Data',records(payload));
    else if(scalar(payload))return {text:safe(payload)};
    else if(payload){
      if(data.current&&app.type!=='api'){
        const now=flatten(data.current),before=flatten(data.previousPeriod);
        // Keep currencies in the column header. Missing prior values stay blank.
        const columns=[...new Set([...Object.keys(now),...Object.keys(before)])];
        add('Comparison',[['Period',...columns],['Previous',...columns.map(k=>before[k]??'')],['Current',...columns.map(k=>now[k]??'')]]);
      }
      for(const [key,rows] of Object.entries(payload)){
        if(Array.isArray(rows)&&!privateKey.test(key))add(label(key),records(rows));
      }
      const summary=Object.fromEntries(Object.entries(payload).filter(([k,v])=>!Array.isArray(v)&&
        !['note','caveat','testMode','period','from','to','partial','current'].includes(k)&&!(data.current&&k==='previousPeriod')));
      const values=flatten(summary);
      if(Object.keys(values).length)add('Overview',[['Report',...Object.keys(values)],[label(topic),...Object.values(values)]]);
    }
    const warning=[data.testMode?'Test mode':'',data.stale?'Older observation':'',data.partial?'Partial results':'',
      data.note,data.caveat].filter(v=>typeof v==='string'&&v).join(' · ');
    const qualifier=[data.testMode?'Test data':'',data.stale?'Stale':'',data.partial||data.note?'Partial':''].filter(Boolean).join(' · ');
    return {tables,warning,qualifier};
  }

  function calendarTable(events){
    return {name:'Schedule',cells:[['Title','Start','End','Availability'],...events.map(e=>[
      e.private?'Private event':e.title,e.when||e.start,e.end,e.availability])]};
  }
  function businessTables(key,term){
    let offset=0;
    const list=[],pages=[];
    const projects=key==='tasks'?new Map(files.filter(f=>f.type==='Folder'&&!f.trash&&!f.archived)
      .map(f=>[f.id,new Set((f.tasks||[]).filter(t=>!t.trash&&!t.archived).map(t=>t.id))])):null;
    do{
      const page=scoutBusinessRecords({source:key,query:term,offset},{mode:'workspace'});
      if(!offset&&key==='deals'&&page.byStage.length){
        const currencies=new Set(page.byStage.map(g=>g.currency));
        for(const currency of currencies){
          const rows=page.byStage.filter(g=>g.currency===currency);
          pages.push({name:'Pipeline · '+currency,cells:[['Stage','Amount · '+currency,'Deals','Missing values'],
            ...rows.map(g=>[g.stage,g.amount,g.count,g.missing])]});
        }
      }
      list.push(...page.items.filter(i=>!projects||projects.get(i.projectId)?.has(i.id)));offset=page.next;
    }while(offset!==null&&list.length<5000);
    const rows=list.map(({name,stage,status,companyId,personId,project,assignee,due,closeDate,amount,currency,when,kind,repeat,median,finalValue})=>
      ({name,stage,status,project,assignee,due,closeDate,amount,currency,when,kind,repeat,median,finalValue}));
    if(rows.length)pages.push({name:business[key],cells:records(rows)});
    return {tables:pages,warning:offset!==null?'First 5,000 records. Narrow the search to see more.':''};
  }
  function filesFor(mode){
    const tabular=['Database','Sheet','Chart','Folder','Space','Form'];
    return files.filter(f=>!f.trash&&!f.archived&&!f.note?.archived&&!f.assistantChat&&
      (f.officeBlob||!['Doc','Slide','Sheet','Chart'].includes(f.type))&&
      (mode==='slides'||mode==='document'||tabular.includes(f.type))&&
      (f.type!=='Drawing'||mode==='document'))
      .map(({type,id,name,updated})=>({type,id,name,updated,source:'file'}));
  }
  function plainFile(f){
    if(f.type==='Database'){
      const {fields,records:rows}=f.content;
      const labels=fields.map(field=>field.name);
      const table=rows.map(r=>fields.map(field=>{
        const v=r.values[field.id];
        if(field.type==='relation')return v?'Linked record':'';
        return Array.isArray(v)?v.join(', '):v;
      }));
      return {tables:[{name:f.name,cells:[labels,...table]}]};
    }
    if(f.type==='Form'){
      const questions=f.content.fields?.map(q=>q.label)||f.content.questions;
      const tables=[{name:'Questions',cells:[['Question','Position'],...(questions||[]).map((q,i)=>[q,i+1])]}];
      if(f.content.responses?.length)tables.push({name:'Saved responses',cells:formResponseRows(f.content.responses,f.content.fields)});
      return {tables,warning:'Saved questions and responses only'};
    }
    if(isContainer(f)){
      const tasks=(f.tasks||[]).filter(t=>!t.trash&&!t.archived);
      const children=files.filter(c=>c.parent===f.id&&!c.trash&&!c.archived&&!c.assistantChat);
      return {tables:[{name:'Tasks',cells:[['Task','Status','Assignee','Due'],...tasks.map(t=>[t.title,t.status,t.assignee,t.due])]},
        {name:'Files',cells:[['File','Type'],...children.map(c=>[c.name,c.type])]}]};
    }
    if(f.type==='Drawing')return {drawing:f.content||[]};
    if(['Chat','Note','Snippet'].includes(f.type))return {text:assistantFileText(f)};
    throw Error('Open the source in Briq to share this format.');
  }
  async function office(blob,type,signal,extension){
    signal.throwIfAborted();
    if(!blob||blob.size>32*1024*1024)throw Error('Choose a file under 32 MB.');
    if(extension==='csv'){
      if(blob.size>4*1024*1024)throw Error('Choose a smaller CSV or paste a selected range.');
      const cells=parseCSV(await blob.text());
      return {tables:[{name:'CSV',cells}]};
    }
    // Parse diagram labels as inert XML. Never mount external SVG or embedded objects.
    if(['svg','vdx','vsdx'].includes(extension)){
      const diagrams=[];
      if(extension==='vsdx'){
        const archive=await readOfficeArchive(blob);
        for(const key of archive.names.filter(k=>/^visio\/pages\/page\d+\.xml$/.test(k)).slice(0,40))
          diagrams.push(await officeArchiveXml(archive,key));
      }else{
        if(blob.size>4*1024*1024)throw Error('Choose a smaller diagram.');
        const xml=await blob.text();
        if(/<!DOCTYPE/i.test(xml))throw Error('Choose a supported diagram.');
        diagrams.push(new DOMParser().parseFromString(xml,'application/xml'));
      }
      const lines=diagrams.map(doc=>{
        if(!doc||doc.getElementsByTagName('parsererror').length)return '';
        for(const tag of ['defs','metadata','script','style','foreignObject','Notes','Comments'])
          for(const el of Array.from(doc.getElementsByTagNameNS('*',tag)))el.remove();
        const nodes=Array.from(doc.getElementsByTagNameNS('*',extension==='svg'?'text':'Text'));
        return nodes.filter(n=>!n.closest('[display="none"],[visibility="hidden"]')).map(n=>n.textContent.trim()).filter(Boolean).join('\n');
      });
      if(!lines.some(Boolean))throw Error('No readable labels. Use screen sharing to display the original diagram.');
      return {text:lines.filter(Boolean).join('\n\n'),warning:'Diagram labels only'};
    }
    if(['doc','rtf','ppt','vsd'].includes(extension)){
      if(window.betaAccount||!canRunOffice)throw Error('Open this legacy file in Briq and save a modern copy.');
      const pdf=await officePreviewPdf(blob,extension,AbortSignal.any([signal,AbortSignal.timeout(45000)]));
      return office(pdf,'PDF',signal);
    }
    if(type==='PDF'){
      const result=await scoutPdf({content:{annotations:[]}},signal,true,blob);
      return {text:result.text.replace(/^\d+ pages\n/,'').replace(/^Page (\d+): /gm,'# Page $1\n'),
        warning:result.text.includes('[Excerpt only]')?'PDF excerpt only':'PDF text only'};
    }
    if(type==='Sheet'){
      const lib=await chartLibrary('workbook');
      const book=lib.read(await blob.arrayBuffer(),{type:'array',dense:true,cellStyles:true,sheetRows:5001});
      const tables=[];
      for(const [i,name] of book.SheetNames.entries()){
        if(book.Workbook?.Sheets?.[i]?.Hidden)continue;
        const sheet=book.Sheets[name];
        if(!sheet?.['!ref'])continue;
        const range=lib.utils.decode_range(sheet['!ref']);
        if(range.e.r>=5000||range.e.c>=512||sheet['!fullref'])throw Error('Use a smaller spreadsheet or paste the selected range.');
        range.s={c:0,r:0};
        const cells=lib.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',range,blankrows:true});
        // Retain cell coordinates, blank hidden rows and columns. No formulas are executed.
        for(const [r,row] of cells.entries())for(const c of row.keys())
          if(sheet['!rows']?.[r]?.hidden||sheet['!cols']?.[c]?.hidden)row[c]='';
        tables.push({name,cells});
      }
      return {tables,warning:'Saved cell values only'};
    }
    const archive=await readOfficeArchive(blob);
    const nodes=(root,key)=>Array.from(root?.getElementsByTagNameNS('*',key)||[]);
    const odf=await officeArchiveXml(archive,'content.xml');
    if(type==='Slide'||type==='Drawing'){
      const slides=[];
      const add=page=>{
        if(page?.documentElement?.getAttribute('show')==='0'||page?.getAttribute?.('presentation:visibility')==='hidden')return;
        const lines=nodes(page,'p').filter(n=>!n.closest('notes,annotation')).map(n=>n.textContent.trim()).filter(Boolean);
        if(lines.length)slides.push([lines[0],lines.slice(1).join('\n')]);
      };
      if(odf){
        for(const el of [...nodes(odf,'notes'),...nodes(odf,'annotation')])el.remove();
        for(const page of nodes(odf,'page'))add(page);
      }else{
        const manifest=await officeArchiveXml(archive,'ppt/presentation.xml');
        const rels=await officeArchiveXml(archive,'ppt/_rels/presentation.xml.rels');
        for(const s of nodes(manifest,'sldId')){
          const ref=nodes(rels,'Relationship').find(r=>r.getAttribute('Id')===s.getAttribute('r:id'))?.getAttribute('Target');
          if(/^(?:\/ppt\/)?slides\/slide\d+\.xml$/.test(ref))add(await officeArchiveXml(archive,ref.replace(/^\/ppt\//,'ppt/').replace(/^slides\//,'ppt/slides/')));
        }
      }
      if(!slides.length)throw Error('No readable slides. Use screen sharing for image-only files.');
      return {slides,warning:'Text only · speaker notes excluded'};
    }
    if(type!=='Doc')throw Error('Choose a readable office document.');
    const doc=odf||await officeArchiveXml(archive,'word/document.xml');
    for(const tag of ['del','annotation','tracked-changes','note','comment','instrText'])for(const el of nodes(doc,tag))el.remove();
    return {text:nodes(doc,'p').map(p=>p.textContent.trim()).filter(Boolean).join('\n'),warning:'Document text only'};
  }


  function session(){
    const workspace=currentMessagesWorkspace(),owner=window.betaAccount,identity=window.briqIdentity?.id,mode=assistantReadingMode();
    const handles=new Map();
    const full=mode==='workspace';
    function check(signal){
      signal?.throwIfAborted();
      if(assistantReadingMode()!==mode||workspace!==currentMessagesWorkspace()||owner!==window.betaAccount||identity!==window.briqIdentity?.id)
        throw Error('Workspace access changed. Reopen the private preview.');
    }
    function grant(signal){
      check(signal);
      if(!full)throw Error('Workspace and connected data require Entire workspace in Scout settings.');
    }
    function add(entry,load){
      const key='source:'+crypto.randomUUID();
      handles.set(key,{...entry,load});
      return {...entry,key};
    }
    function calendar(key,params,signal){
      const start=new Date(params.start+'T00:00:00'),end=new Date(params.end+'T00:00:00');
      end.setDate(end.getDate()+1);
      if(!(end>start)||end-start>32*86400000)throw Error('Choose a date range of up to 31 days.');
      if(key==='calendar'){
        const events=workspaceRecords.filter(r=>['meeting','event'].includes(r.type)&&!r.trash&&visibleCalendarRecord(r))
          .flatMap(r=>calendarOccurrences(r,start,end).map(({item})=>item));
        return {tables:[calendarTable(events)]};
      }
      const range=new URLSearchParams({start:start.toISOString(),end:end.toISOString()});
      return cloudCalendarRequest(key+'/events?'+range).then(({events})=>({tables:[calendarTable(events)]}));
    }
    const choice=(title,items)=>({choose:title,items:items.map(([name,load])=>add({name},load))});
    async function rooms(type,term,signal){
      const inbox=await collabRequest('inbox',{workspace},undefined,signal);
      const board=type==='boards';
      return choice(board?'Whiteboard':'Conversation',inbox.rooms.filter(r=>(r.kind==='board')===board&&r.name?.toLowerCase().includes(term.toLowerCase()))
        .map(r=>[r.name,async(params,signal)=>{
          const {items}=await collabRequest('history',{workspace,room:r.id},undefined,signal);
          if(!board)return {tables:[{name:'Messages',cells:[['Author','Message'],...items.slice(-25).map(i=>[i.author,i.message])]}],warning:'Latest 25 messages · text only'};
          const shapes=new Map();
          for(const {shape} of items.sort((a,b)=>a.sent-b.sent||a.id.localeCompare(b.id))){
            if(shape.type==='erase')shapes.delete(shape.id);
            else shapes.set(shape.id,shape);
          }
          return {tables:[{name:'Board',cells:[['Item','Text'],...[...shapes.values()].map(s=>[s.type,s.text])]}],warning:'Recent board items · labels and text only'};
        }]));
    }
    function drafts(term){
      const list=workspaceRecords.filter(r=>r.type==='draft'&&!r.trash&&!r.archived&&(r.title||'').toLowerCase().includes(term.toLowerCase()));
      return choice('Draft',list.map(r=>[r.title||'Untitled draft',async(p,signal)=>{
        const verify=()=>{
          grant(signal);
          if(!workspaceRecords.some(item=>item.id===r.id&&item.type==='draft'&&!item.trash&&!item.archived&&item.updated===r.updated))
            throw Error('The draft changed. Reopen the preview.');
        };
        verify();
        return {text:r.body||'',warning:'Draft text only',verify};
      }]));
    }
    function meetings(term){
      const visible=r=>r.type==='meeting'&&!r.trash&&!r.archived&&visibleCalendarRecord(r);
      return choice('Meeting',workspaceRecords.filter(r=>visible(r)&&r.title.toLowerCase().includes(term.toLowerCase()))
        .map(r=>[r.title+' · '+r.when,async(p,signal)=>{
          const verify=()=>{
            grant(signal);
            if(!workspaceRecords.some(item=>item.id===r.id&&visible(item)&&item.meetingArchiveAccess===r.meetingArchiveAccess))
              throw Error('This meeting is no longer available.');
          };
          verify();
          const notes=files.filter(f=>f.meetingId===r.id&&f.type==='Note'&&!f.trash&&!f.note?.archived).map(noteText);
          const room=meetingRoomId(r.url);
          if(room&&r.meetingArchiveAccess){
            const get=async path=>{
              verify();
              const res=await fetch('/api/meetings/'+room+'/archive'+path,{headers:{'X-Meeting-Archive':r.meetingArchiveAccess},cache:'no-store',signal});
              if(!res.ok)throw Error('The meeting archive is unavailable.');
              return res.json();
            };
            const {sessions}=await get('');
            const latest=sessions.sort((a,b)=>Date.parse(b.created)-Date.parse(a.created))[0];
            if(latest){
              const saved=await get('/'+encodeURIComponent(latest.id)+'/summary');
              if(saved.notes)notes.push(saved.notes);
              if(saved.transcript)notes.push('# Transcript\n'+saved.transcript);
            }
          }
          return {text:notes.join('\n\n'),warning:'Saved notes and latest available transcript',verify};
        }]));
    }
    function list(format){
      check();
      const entries=[];
      if(full){
        for(const [key,name] of Object.entries(business))
          entries.push(add({name,tag:key,group:'Workspace',filter:'Filter records'},p=>businessTables(key,p.term)));
        entries.push(add({name:'Briq Calendar',tag:'calendar',group:'Workspace',calendar:true},(p,s)=>calendar('calendar',p,s)));
        entries.push(add({name:'Saved drafts',tag:'drafts',group:'Workspace',filter:'Find a draft'},p=>drafts(p.term)));
        entries.push(add({name:'Meeting materials',tag:'meetings',group:'Workspace',filter:'Find a meeting'},p=>meetings(p.term)));
        for(const [tag,name] of [['messages','Messages'],['boards','Whiteboards']])
          entries.push(add({name,tag,group:'Workspace',filter:'Filter by name'},(p,s)=>rooms(tag,p.term,s)));
      }
      for(const f of filesFor(format)){
        entries.push(add({name:f.name,group:'More files',type:f.type,updated:f.updated,tag:'file'},async(p,signal)=>{
          const verify=()=>{
            check(signal);
            if(!filesFor(format).some(item=>item.id===f.id&&item.updated===f.updated))throw Error('The file changed. Reopen the private preview.');
          };
          verify();
          const file=files.find(item=>item.id===f.id);
          const result=file.officeBlob?await office(await savedOfficeBlob(file),file.type,signal,file.officeExtension):plainFile(file);
          return {...result,verify};
        }));
      }
      return entries;
    }
    const connectionIdentity=a=>a?.connected?JSON.stringify([a.email,a.connectionId,a.site,a.mailboxes?.map(m=>[m.email,m.connectionId])]):null;
    async function discover(signal){
      grant(signal);
      const [status,calendars,info]=await Promise.all([
        refreshPluginAccounts(signal).catch(()=>null),
        cloudCalendarRequest('status').catch(()=>null),
        agentConnect.supported()?agentAutomation.request('connections',undefined,workspace,signal).catch(()=>null):null
      ]);
      grant(signal);
      const entries=[],unreadable=new Set(),available=new Set();
      for(const [key,name] of Object.entries(accounts)){
        const isCalendar=Object.hasOwn(calendarNames,key);
        const identity=connectionIdentity((isCalendar?calendars:status)?.[key]);
        if(!identity)continue;
        available.add(key);
        const verify=async signal=>{
          grant(signal);
          const accounts=await (isCalendar?cloudCalendarRequest('status'):refreshPluginAccounts(signal));
          if(connectionIdentity(accounts?.[key])!==identity)
            throw Error('The connected account changed. Reopen the preview.');
          grant(signal);
        };
        const entry={name,tag:key,group:'Connected apps'};
        if(isCalendar)entry.calendar=true;
        else entry.filter=mailProviders.includes(key)?'Search mail':'Find a file or page';
        entries.push(add(entry,async(params,signal)=>{
          await verify(signal);
          if(entry.calendar)return {...await calendar(key,params,signal),verify};
          const request={signal,scopeMode:mode,appAccounts:status,cloudFiles:new Map(),mailItems:new Map()};
          const mail=mailProviders.includes(key);
          const page=async(index,signal)=>{
            request.signal=signal;
            const result=mail?await scoutMailPage(key,params.term,index,request):await scoutCloudPage(key,params.term,index,request);
            const options=[];
            for(const row of result.matches){
              if(row.folder)continue;
              if(mail)options.push([[row.subject||'(No subject)',row.from,row.date].filter(Boolean).join(' · '),async(p,s)=>{
                await verify(s);
                return {text:[row.subject,row.from,row.date,'',row.body].join('\n'),warning:row.truncated?'Message excerpt only':'',verify};
              }]);
              else options.push([row.name,async(p,s)=>{
                await verify(s);
                const item=request.cloudFiles.get(row.id).item;
                const path='?id='+encodeURIComponent(item.id);
                if(key==='notion'){
                  const table=item.kind==='database';
                  const data=await notionRequest((table?'table':'content')+path,undefined,s);
                  return table?{tables:[{name:'Table',cells:records(data.rows)}],verify}:
                    {text:[data.content,...(data.items||[]).map(i=>(i.done?'☑ ':'☐ ')+i.text)].join('\n'),verify};
                }
                if(key==='onenote'){
                  const data=await oneNoteRequest('content'+path,undefined,s);
                  const t=document.createElement('template');
                  t.innerHTML=data.html;
                  for(const n of t.content.querySelectorAll('script,style,[hidden]'))n.remove();
                  for(const n of t.content.querySelectorAll('p,br,li,h1,h2,h3'))n.append('\n');
                  return {text:t.content.textContent.trim(),verify};
                }
                const res=await fetch(cloudEndpoint(key,'content'+path),{cache:'no-store',signal:s});
                if(!res.ok)throw Error('Could not read that file. Check the account and try again.');
                const ext=res.headers.get('X-Workspace-Extension');
                if(!Object.hasOwn(officeExtensions,ext)&&!['csv','pdf','svg','vsd','vdx','vsdx'].includes(ext))throw Error('Choose a supported file.');
                return {...await office(await res.blob(),ext==='pdf'?'PDF':officeExtensions[ext],s,ext),verify};
              }]);
            }
            if(result.next!=null)options.push(['Next results…',async(p,s)=>{await verify(s);return page(result.next,s);}]);
            return {...choice(mail?'Message':'File or page',options),warning:result.issues?.length?'Some mailboxes could not be read.':''};
          };
          return page(0,signal);
        }));
      }
      for(const app of info?.apps||[]){
        if(app.kind==='destination'){unreadable.add(app.service||app.name);continue;}
        if(app.kind!=='data'||app.builtin||!Object.hasOwn(reports,app.type))continue;
        const name=app.name===app.service?app.name:app.name+' · '+app.service;
        const topics=reports[app.type],version=app.at;
        const filter=app.type==='alphavantage'?'Ticker':/^(?:airtable|facebook|instagram)$/.test(app.type)?'Filter text':'';
        const verify=async signal=>{
          grant(signal);
          const state=await agentAutomation.request('connections',undefined,workspace,signal);
          grant(signal);
          if(!state.apps?.some(a=>a.id===app.id&&a.type===app.type&&a.kind==='data'&&a.at===version))
            throw Error('The connection changed. Reload the source list.');
        };
        entries.push(add({name,tag:app.type,group:'Connected apps',topics,filter},async(params,signal)=>{
          const {topic,period,term}=params;
          if(!topics.includes(topic))throw Error('Choose an available report.');
          await verify(signal);
          const data=await scoutDataRead({signal,scopeMode:mode},{kind:'data',id:app.id,topic,period,find:term,
            timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone});
          return {...reportTables(app,topic,data),verify};
        }));
      }
      // Use the same read-only projection as Plugins. Discovery never loads records.
      if(typeof pluginReaders!=='undefined')for(const [name,[key]] of pluginReaders){
        const identity=connectionIdentity(status?.[key]);
        if(!identity||available.has(key))continue;
        available.add(key);
        const verify=async signal=>{
          grant(signal);
          const latest=await refreshPluginAccounts(signal);
          grant(signal);
          if(connectionIdentity(latest?.[key])!==identity)throw Error('The connected account changed. Reopen the preview.');
        };
        async function load(list,signal){
          await verify(signal);
          const result=await accountRequest(key,'list'+(list?'?list='+encodeURIComponent(list):''),undefined,signal);
          grant(signal);
          const rows=result.items||[];
          const warning=result.partial?'First page only.':'';
          if(rows.some(r=>r.list)&&!list){
            const choices=rows.filter(r=>r.list).map(r=>[safe(r.title),(_,s)=>load(r.list,s)]);
            return {...choice('List',choices),warning};
          }
          const cells=[['Title','Details','Date'],...rows.map(r=>[r.title,r.detail,r.date].map(safe))];
          return {tables:[{name,cells}],warning,verify};
        }
        entries.push(add({name:name+' · Records',tag:key,group:'Connected apps'},(_,s)=>load('',s)));
      }
      if(typeof pluginServers!=='undefined'&&typeof pluginApps!=='undefined')for(const app of pluginApps){
        if(!pluginServers.isServer(app))continue;
        const preview=pluginServers.preview(app);
        if(!preview)continue;
        const verify=s=>{grant(s);preview.verify(s);};
        entries.push(add({name:app.name,tag:'server',group:'Connected apps'},async(_,s)=>{
          verify(s);
          const {labels,count}=await preview.load(s);
          verify(s);
          const cells=labels.length?[['Name'],...labels.map(v=>[safe(v)])]:[['Records'],[String(count)]];
          return {tables:[{name:app.name,cells}],verify,warning:labels.length<count?
            'Showing '+labels.length+' labels from '+count+' records.':''};
        }));
      }
      for(const name of addedPlugins||[]){
        const provider=pluginAccountKeys.get(name)||fileConnectors.get(name)?.account;
        if(!available.has(provider)&&!entries.some(e=>e.name===name||e.name===name+' · Records'||e.tag===name.toLowerCase()))
          unreadable.add(name);
      }
      return {entries,unreadable:[...unreadable],incomplete:!info||!status||!calendars};
    }
    async function read(key,params,signal){
      const entry=handles.get(key);
      if(!entry)throw Error('Reopen the preview to choose this source.');
      if(entry.tag==='file')check(signal);else grant(signal);
      const result=await entry.load(params,signal);
      check(signal);
      if(result.choose&&!result.items.length)throw Error(result.warning||'No matching items. Try a different search.');
      if(result.tables){
        result.tables=result.tables.filter(t=>t.cells?.length>1);
        if(!result.tables.length)throw Error('No rows to present for this selection.');
      }
      if(result.text!==undefined&&!result.text.trim())throw Error('This source contains no readable text.');
      return result;
    }
    return {list,discover,read,check,full};
  }
  return {session,reports,reportTables,office};
})();
// Only the private same-origin meeting frame uses this bridge.
function meetingSourceSession(){return meetingSources.session();}

const crmKinds = {
  person:{label:'Person',plural:'People',icon:'profile'},
  company:{label:'Company',plural:'Companies',icon:'folder'},
  deal:{label:'Deal',plural:'Deals',icon:'project'},
  call:{label:'Call',plural:'Calls',icon:'phone'},
  list:{label:'List',plural:'Lists',icon:'libraryList'}
};
const crmViews = {
  person:crmKinds.person,company:crmKinds.company,deal:crmKinds.deal,call:crmKinds.call,
  reports:{plural:'Reports',icon:'chart'},list:crmKinds.list,directory:{plural:'Directory',icon:'directory'}
};
const crmStages = ['Lead','Qualified','Proposal','Won','Lost'];
const crmCurrencies = ['USD','EUR','GBP','CAD','AUD','JPY','CHF','INR'];
function crmDealValue(record) {
  return record.amount!=='' && record.amount!=null ? new Intl.NumberFormat(undefined,{style:'currency',currency:record.currency || 'USD'}).format(record.amount) : '';
}
const crmStorage=activeOrganization?workspaceStorage:localStorage;
const crmStorageKey = () => activeOrganization?'briq.org.crm': 'briq.crm.records.v1.'+(window.briqIdentity?.id || window.betaAccount?.id || window.betaAccount?.email || 'local');
const crmState = {kind:'deal',id:null,query:''};

function crmSelection() { return {kind:crmState.kind,id:crmState.id}; }
function restoreCrmSelection({kind,id} = {}) {
  crmState.kind=Object.hasOwn(crmViews,kind)?kind:'deal';
  crmState.id=id || null;
  crmState.query='';
}
function crmNavigate(kind,id=null) {
  const changedRecord=kind!==crmState.kind || id!==crmState.id;
  if(view!=='CRM' || folder || activeEditor)return navigate('CRM',null,null,null,{kind,id});
  workspaceNavigation.remember();
  restoreCrmSelection({kind,id});
  const host=$('local-workspace');
  renderCrm(host);
  if(changedRecord){
    const heading=host.querySelector('.crm-detail h2');
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
    else host.querySelector('[aria-label="CRM collection"]')?.focus({preventScroll:true});
    host.closest('main')?.scrollTo(0,0);
  }
  document.dispatchEvent(new Event('workspace-page-navigated'));
  workspaceNavigation.changed();
}
function renderCrmNavigation(ui) {
  const createMenu=workspaceAccess('crm')===2&&ui.disclosure('New','plus');
  for(const [kind,{label,icon}] of Object.entries(crmKinds)){
    if(!createMenu)break;
    const row=createMenu.item(label,icon,()=>crmEditor(kind));
    row.closest('details').classList.add('sidebar-create-menu');
  }
  for(const [kind,{plural,icon}] of Object.entries(crmViews)){
    ui.item(plural,icon,()=>crmNavigate(kind),crmState.kind===kind && view==='CRM');
  }
}

function crmRead() {
  const records=JSON.parse(crmStorage.getItem(crmStorageKey()) || '[]');
  if(!Array.isArray(records))throw Error('CRM records could not be read.');
  return records;
}
function crmValidate(records) {
  if(!Array.isArray(records) || records.some(record=>!record || typeof record.id!=='string' || !record.id.trim() || record.id.length>500))throw Error('Each CRM record needs a valid ID.');
  const index=new Map(records.map(record=>[record.id,record]));
  if(index.size!==records.length)throw Error('Each CRM record needs a unique ID.');
  for(const record of records){
    if(typeof record.name!=='string' || !record.name.trim() || record.name.length>300 || !Object.hasOwn(crmKinds,record.kind))throw Error('Each record needs a name and a valid type.');
    for(const key of ['companyId','personId','email','domain','notes','fileId','currency','closeDate']){
      if(record[key]!=null && typeof record[key]!=='string')throw Error('Invalid '+key+' on '+record.name+'.');
    }
    for(const [key,kind] of [['companyId','company'],['personId','person']]){
      if(record[key] && index.get(record[key])?.kind!==kind)throw Error(record.name+' refers to an unknown '+kind+'.');
    }
    if(record.kind==='call' && record.when && (typeof record.when!=='string' || !Number.isFinite(Date.parse(record.when))))throw Error('Enter a valid call date.');
    if(record.kind==='list' && (!Array.isArray(record.members) || record.members.some(id=>!['company','person'].includes(index.get(id)?.kind))))throw Error('A list member is no longer available.');
    if(record.kind==='deal'){
      if(!crmStages.includes(record.stage))throw Error('Choose a valid stage for '+record.name+'.');
      if(record.amount!=null && record.amount!=='' && (!Number.isFinite(Number(record.amount)) || Number(record.amount)<0))throw Error('Enter a positive deal value or zero for '+record.name+'.');
      if(record.currency && !crmCurrencies.includes(record.currency))throw Error('Choose a supported currency for '+record.name+'.');
      if(record.closeDate){
        const date=calendarDate(record.closeDate);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(record.closeDate)||!Number.isFinite(+date)||localDayKey(date)!==record.closeDate)throw Error('Enter a valid close date for '+record.name+'.');
      }
    }
  }
}
async function crmCommit(previous, next) {
  const key=crmStorageKey();
  const commit=()=>{
    const merged=mergeChangedRecords(previous,next,crmRead());
    crmValidate(merged);
    crmStorage.setItem(key,JSON.stringify(merged));
    return merged;
  };
  return navigator.locks ? navigator.locks.request(key,commit) : commit();
}
async function crmDelete(current,previous,onDelete=()=>crmNavigate(current.kind)) {
  const linked=previous.filter(record=>record.companyId===current.id || record.personId===current.id || record.members?.includes(current.id));
  const message='Delete '+current.name+'?'+(linked.length?' The '+linked.length+' related '+(linked.length===1?'record will':'records will')+' be kept.':'');
  if(!await workspaceConfirm(message,'Delete '+crmKinds[current.kind].label.toLowerCase()))return;
  const next=previous.filter(record=>record.id!==current.id).map(record=>{
    if(record.members?.includes(current.id))return {...record,members:record.members.filter(key=>key!==current.id)};
    if(record.companyId===current.id)return {...record,companyId:''};
    if(record.personId===current.id)return {...record,personId:''};
    return record;
  });
  try{await crmCommit(previous,next);onDelete();}
  catch(error){workspaceAlert(error.message);}
}
function crmSorted(records) {
  return records.slice().sort((a,b)=>libraryCollator.compare(a.name,b.name));
}

function crmEditor(kind,id=null,links={},onSave=crmNavigate) {
  if(!requireWorkspaceEdit('crm'))return;
  const previous=crmRead();
  const saved=previous.find(item=>item.kind===kind && item.id===id);
  if(id && !saved)return workspaceAlert('This record is no longer available.');
  const initial=saved || links;
  const dialog=$('file-action-dialog'), form=element('form');
  const noun=view==='Organizations' && kind==='company'?'organization':crmKinds[kind].label.toLowerCase();
  const title=(saved?'Edit ':'New ')+noun;
  $('file-action-title').textContent=title;
  const name=field('Name','input',initial.name || '',form);
  name.required=true;name.maxLength=300;
  const fields={};
  function text(key,label,type='text'){
    const control=field(label,'input',initial[key] || '',form);
    control.type=type;control.maxLength=320;fields[key]=control;
  }
  function choice(key,label,items){
    const control=field(label,'select','',form);
    for(const [value,caption] of items)control.add(new Option(caption,value));
    control.value=initial[key] || items[0][0];fields[key]=control;
    return control;
  }
  function link(key,label,target){
    return choice(key,label,[['','None'],...crmSorted(previous.filter(record=>record.kind===target)).map(record=>[record.id,record.name])]);
  }
  if(kind==='company')text('domain','Company domain');
  if(kind==='person')text('email','Email','email');
  if(kind!=='company' && kind!=='list')link('companyId','Company','company');
  if(kind==='call' || kind==='deal')link('personId','Contact','person');
  if(kind==='call'){
    text('when','Call time','datetime-local');
    const now=new Date();
    fields.when.value=initial.when || localDayKey(now)+'T'+now.toTimeString().slice(0,5);
    fields.when.required=true;
  }
  let readMembers;
  if(kind==='list'){
    const contacts=crmSorted(previous.filter(r=>['company','person'].includes(r.kind)));
    readMembers=toolChecklist(form,'People and companies',contacts,initial.members);
  }
  if(kind==='deal'){
    choice('stage','Stage',crmStages.map(stage=>[stage,stage]));
    text('amount','Deal value','number');fields.amount.min='0';fields.amount.step='any';
    choice('currency','Currency',crmCurrencies.map(code=>[code,code]));
    text('closeDate','Expected close date','date');
  }
  const liveFiles=crmSorted(files.filter(file=>!file.trash && !isContainer(file)));
  const fileOptions=[['','None'],...liveFiles.map(file=>[file.id,file.name+' · '+file.type])];
  if(initial.fileId && !liveFiles.some(file=>file.id===initial.fileId))fileOptions.push([initial.fileId,'Unavailable file']);
  choice('fileId','Linked file',fileOptions);
  fields.notes=field('Notes','textarea',initial.notes || '',form);
  fields.notes.maxLength=32000;
  const status=element('p');status.setAttribute('role','status');
  const actions=element('div','','dialog-actions');
  const submit=element('button',saved?'Save changes':'Create '+noun,'primary');
  actions.append(button('Cancel',()=>dialog.close()),submit);form.append(status,actions);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    if(!name.value.trim()){name.focus();return;}
    const record={...saved,id:saved?.id || crypto.randomUUID(),kind,name:name.value.trim()};
    for(const [key,control] of Object.entries(fields))record[key]=control.value.trim();
    if(readMembers)record.members=readMembers();
    submit.disabled=true;
    try{
      await crmCommit(previous,saved?previous.map(item=>item.id===id?record:item):[...previous,record]);
      dialog.close();onSave(kind,record.id);
    }catch(error){status.textContent=error.message;}
    finally{submit.disabled=false;}
  };
  $('file-action-body').replaceChildren(form);dialog.showModal();name.focus();
}

const crmCsvHeaders=['Record ID','Type','Name','Company ID','Person ID','Stage','Email','Domain','Notes','Deal value','Currency','Close date','Linked file ID','Call time','Member IDs'];
function crmCsvRows(records){
  return [crmCsvHeaders,...crmSorted(records).map(r=>[r.id,r.kind,r.name,r.companyId,r.personId,r.stage,r.email,r.domain,r.notes,r.amount,r.currency,r.closeDate,r.fileId,r.when,r.members?JSON.stringify(r.members):''])];
}
function crmImport(){
  const previous=crmRead();
  const sample=[crmCsvHeaders,['c1','company','Example Studio','','','','','example.com',''],['p1','person','Alex Chen','c1','','','alex@example.com','',''],['d1','deal','Studio expansion','c1','p1','Proposal','','','']];
  importCsvDialog('Import CRM records','Type and Name are required. Use Record ID, Company ID and Person ID to preserve links. Matching record IDs update existing records. Blank IDs create new records.',sample,rows=>{
    const index=new Map(previous.map(record=>[record.id,record])), seen=new Set();
    rows.forEach((row,n)=>{
      const kind=(row.type || '').toLowerCase(),name=row.name?.trim(),id=row['record id'] || crypto.randomUUID();
      const fail=message=>{throw Error('Row '+(n+2)+': '+message)};
      if(!Object.hasOwn(crmKinds,kind))fail('Type must be company, person, deal, call or list.');
      if(!name || name.length>300)fail('Name must be between 1 and 300 characters.');
      if(seen.has(id))fail('Record ID occurs more than once.');
      seen.add(id);
      const old=index.get(id);
      if(old && old.kind!==kind)fail('A matching record has a different type.');
      const r={...old,id,kind,name};
      const fields={notes:'notes',fileId:'linked file id',...(kind==='company'?{domain:'domain'}:{companyId:'company id'}),...(kind==='person'?{email:'email'}:{}),...(kind==='deal'?{personId:'person id',stage:'stage',amount:'deal value',currency:'currency',closeDate:'close date'}:{})};
      for(const [key,header] of Object.entries(fields)){
        if(Object.hasOwn(row,header))r[key]=row[header];
      }
      if(kind==='call'){
        r.personId=row['person id'] ?? r.personId;
        r.when=row['call time'] ?? r.when;
      }
      if(kind==='list')r.members=row['member ids']?JSON.parse(row['member ids']):r.members || [];
      if(kind==='deal'){
        if(r.currency)r.currency=r.currency.toUpperCase();
        const stage=r.stage||crmStages[0];
        r.stage=crmStages.find(value=>value.toLowerCase()===stage.toLowerCase());if(!r.stage)fail('Unknown deal stage.');
      }
      index.set(id,r);
    });
    const next=[...index.values()];crmValidate(next);
    return async()=>{await crmCommit(previous,next);crmNavigate(crmState.kind);};
  });
}

function crmOverview(page,kind,records){
  const {heading,action,toolRow,empty}=workspaceTools;
  page.classList.add('tool-page');
  if(kind==='reports'){
    heading(page,'Reports',action('Export records',()=>chartExportCsv('CRM records',crmCsvRows(records)),'sheetDownload'));
    for(const [key,def] of Object.entries(crmKinds)){
      const total=records.filter(item=>item.kind===key).length;
      toolRow(page,def.icon,def.plural,'',()=>crmNavigate(key),element('strong',String(total)));
    }
    const stages=element('section','','tool-related');
    heading(stages,'Deal pipeline');
    for(const stage of crmStages){
      const deals=records.filter(item=>item.kind==='deal' && item.stage===stage);
      const totals=new Map();
      for(const deal of deals){
        const currency=deal.currency || 'USD';
        if(deal.amount!=null && deal.amount!=='')totals.set(currency,(totals.get(currency)||0)+Number(deal.amount));
      }
      const amounts=Array.from(totals,([currency,amount])=>crmDealValue({currency,amount})).join(' · ');
      toolRow(stages,'project',stage,amounts,null,element('span',deals.length+' deal'+(deals.length===1?'':'s')));
    }
    page.append(stages);
    return;
  }
  const search=element('input');
  search.type='search';
  search.ariaLabel=search.placeholder='Search directory';
  const [find,field]=agendaSearch(search);
  heading(page,'Directory',find);
  const list=element('div');
  page.append(field,list);
  const contacts=crmSorted(records.filter(item=>['person','company'].includes(item.kind)));
  function draw(){
    list.replaceChildren();
    for(const item of contacts){
      const description=[item.email,item.domain,records.find(r=>r.id===item.companyId)?.name].filter(Boolean).join(' · ');
      if(!(item.name+' '+description).toLowerCase().includes(search.value.trim().toLowerCase()))continue;
      toolRow(list,crmKinds[item.kind].icon,item.name,description,()=>crmNavigate(item.kind,item.id));
    }
    if(!list.childElementCount && !contacts.length && !search.value.trim()){
      const panel=emptyPanel('people','No contacts yet','Add your first contact to CRM.');
      panel.append(action('New person',()=>crmEditor('person'),'plus'));
      list.append(panel);
    }
    else if(!list.childElementCount)empty(list,'directory',contacts.length?'No matches':'No contacts yet',contacts.length?'Try another search.':'Add a person or company to the directory.',action('New person',()=>crmEditor('person'),'plus'));
  }
  search.oninput=draw;
  draw();
}

function renderCrm(host){
  const {kind,id}=crmState, definition=crmKinds[kind], page=element('section','','crm-page');
  host.replaceChildren(page);
  let records;
  try{records=crmRead();}catch(error){page.append(element('p','Unable to open CRM records. '+error.message));return;}
  if(!definition)return crmOverview(page,kind,records);
  const byId=new Map(records.map(record=>[record.id,record]));
  const current=byId.get(id);
  const editable=workspaceAccess('crm')===2;
  const toolbar=element('header','','crm-toolbar');
  const collection=element('select');collection.ariaLabel='CRM collection';
  for(const [key,kindDef] of Object.entries(crmViews))collection.add(new Option(kindDef.plural,key));
  collection.value=kind;collection.onchange=()=>crmNavigate(collection.value);
  const add=button('',()=>crmEditor(kind),'crm-create');add.ariaLabel='New '+definition.label.toLowerCase();add.append(outlineIcon('plus'),element('span',add.ariaLabel));
  const search=element('input');search.type='search';search.placeholder='Search '+definition.plural.toLowerCase();search.ariaLabel=search.placeholder;search.value=crmState.query;
  const [find,searchField]=agendaSearch(search);
  if(search.value){searchField.hidden=false;find.setAttribute('aria-expanded','true');}
  const [more,options]=toolbarMore('More CRM actions',[
    ...(editable?[['Import CRM records',crmImport]]:[]),['Export CRM records',()=>chartExportCsv('CRM records',crmCsvRows(crmRead()))],
    ...(editable && current && current.kind===kind?[['Delete '+definition.label.toLowerCase(),()=>crmDelete(current,records)]]:[])
  ]);
  let layout=crmStorage.getItem(crmStorageKey()+'.layout')==='list'?'list':'board';
  toolbar.append(collection);
  const group=element('div','','crm-layout');group.setAttribute('role','group');group.ariaLabel='Deal layout';
  function setLayout(value){
    layout=value;crmStorage.setItem(crmStorageKey()+'.layout',value);
    for(const control of group.children)control.setAttribute('aria-pressed',String(control.dataset.layout===layout));
    draw();
  }
  if(kind==='deal'){
    for(const [value,label,icon] of [['board','Board view','libraryGrid'],['list','List view','libraryList']]){
      const control=button('',()=>setLayout(value));control.dataset.layout=value;control.title=control.ariaLabel=label;
      control.setAttribute('aria-pressed',String(value===layout));control.append(outlineIcon(icon));group.append(control);
    }
    toolbar.append(group);
  }
  if(editable)toolbar.append(add);
  toolbar.append(find,more,options);
  page.append(toolbar,searchField);
  const area=element('div','','crm-workspace'),list=element('section','','crm-list');
  list.ariaLabel=definition.plural;
  area.append(list);page.append(area);
  const summary=record=>kind==='list'?record.members.length+' member'+(record.members.length===1?'':'s'):
    [kind==='call' && record.when?new Date(record.when).toLocaleString():'',byId.get(record.personId)?.name,record.email || record.domain || byId.get(record.companyId)?.name,record.kind==='person'?byId.get(record.companyId)?.name:''].filter(Boolean).filter((value,i,items)=>items.indexOf(value)===i).join(' · ');
  async function changeStage(record,value){
    if(record.stage===value)return;
    try{
      await crmCommit(records,records.map(r=>r.id===record.id?{...r,stage:value}:r));
      crmNavigate(kind,crmState.id);
    }catch(error){workspaceAlert(error.message);renderCrm(host);}
  }
  function row(record){
    const open=button('',()=>crmNavigate(kind,record.id),'crm-entry');
    open.setAttribute('aria-pressed',String(record.id===id));
    if(kind==='deal' && layout==='board'){
      open.draggable=editable;
      open.ondragstart=event=>{event.dataTransfer.setData('application/x-briq-deal',record.id);event.dataTransfer.effectAllowed='move';};
    }
    open.append(outlineIcon(definition.icon),element('strong',record.name));
    const info=[summary(record),record.kind==='deal'?crmDealValue(record):'',record.kind==='deal'&&layout==='list'?record.stage:''].filter(Boolean).join(' · ');if(info)open.append(element('small',info));
    return open;
  }
  function draw(){
    list.replaceChildren();
    const term=crmState.query.trim().toLowerCase();
    const found=crmSorted(records.filter(r=>r.kind===kind && [r.name,r.email,r.domain,r.stage,byId.get(r.companyId)?.name,byId.get(r.personId)?.name].some(value=>value?.toLowerCase().includes(term))));
    if(kind==='call')found.sort((a,b)=>(b.when || '').localeCompare(a.when || ''));
    if(!found.length){
      if(!term && kind==='person'){
        const panel=emptyPanel('people','No contacts yet','Add your first contact to CRM.');
        if(editable)panel.append(button('Import records',crmImport));
        list.append(panel);
        return;
      }
      const empty=element('div','','crm-empty');
      empty.append(outlineIcon(definition.icon),element('h2',term?'No matching '+definition.plural.toLowerCase():'No '+definition.plural.toLowerCase()+' yet'));
      if(term)empty.append(button('Clear search',()=>{crmState.query=search.value='';draw();search.focus()}));
      else if(editable)empty.append(button('Import records',crmImport));
      list.append(empty);return;
    }
    if(kind!=='deal' || layout==='list'){list.append(...found.map(row));return;}
    const board=element('div','','crm-pipeline');
    for(const stage of crmStages){
      const entries=found.filter(r=>r.stage===stage), lane=element('section','','crm-stage');
      lane.ariaLabel=stage;
      lane.ondragover=event=>{
        if(!event.dataTransfer.types.includes('application/x-briq-deal'))return;
        event.preventDefault();event.dataTransfer.dropEffect='move';lane.classList.add('is-drop-target');
      };
      lane.ondragleave=event=>{if(!lane.contains(event.relatedTarget))lane.classList.remove('is-drop-target');};
      lane.ondrop=event=>{
        const record=byId.get(event.dataTransfer.getData('application/x-briq-deal'));
        lane.classList.remove('is-drop-target');
        if(record?.kind==='deal'){event.preventDefault();changeStage(record,stage);}
      };
      const label=element('h2',stage);label.append(element('small',String(entries.length)));
      lane.append(label,...entries.map(row));board.append(lane);
    }
    list.append(board);
  }
  search.oninput=()=>{crmState.query=search.value;draw();};
  draw();
  if(!current || current.kind!==kind)return;
  const detail=element('section','','crm-detail');
  detail.ariaLabel='Record details';area.classList.add('has-selection');
  const head=element('header');
  const back=button('Back to '+definition.plural.toLowerCase(),()=>crmNavigate(kind),'crm-back');
  const heading=element('h2',current.name);
  head.append(back,heading);
  if(editable)head.append(button('Edit '+definition.label.toLowerCase(),()=>crmEditor(kind,id)));
  detail.append(head);
  const facts=element('dl');
  function fact(label,value){if(value)facts.append(element('dt',label),element('dd',value));}
  if(kind==='call' && current.when)fact('Call time',new Date(current.when).toLocaleString());
  fact('Email',current.email);fact('Domain',current.domain);
  if(kind==='deal'){
    const stage=element('select');stage.ariaLabel='Deal stage';
    for(const name of crmStages)stage.add(new Option(name));
    stage.value=current.stage;
    fact('Value',crmDealValue(current));
    fact('Expected close',current.closeDate?calendarDate(current.closeDate).toLocaleDateString(undefined,{dateStyle:'medium'}):'');
    const value=element('dd');value.append(stage);facts.append(element('dt','Stage'),value);
    stage.onchange=async()=>{
      stage.disabled=true;
      await changeStage(current,stage.value);
      host.querySelector('[aria-label="Deal stage"]')?.focus({preventScroll:true});
    };
  }
  if(facts.childElementCount)detail.append(facts);
  if(current.notes)detail.append(element('p',current.notes,'crm-notes'));
  if(current.fileId){
    const file=files.find(item=>item.id===current.fileId&&!item.trash);
    const linked=element('section','','crm-relations');linked.append(element('h3','Linked file'));
    if(file){const open=button(file.name,()=>openWorkspaceFile(file));open.prepend(workspaceFileIcon(file.type));linked.append(open);}
    else linked.append(element('small','File unavailable'));
    detail.append(linked);
  }
  function related(label,items,newKind){
    if(!items.length && !newKind)return;
    const section=element('section','','crm-relations');section.append(element('h3',label));
    for(const item of crmSorted(items)){
      const go=button(item.name,()=>crmNavigate(item.kind,item.id));go.prepend(outlineIcon(crmKinds[item.kind].icon));section.append(go);
    }
    if(editable&&newKind)section.append(button('Add '+crmKinds[newKind].label.toLowerCase(),()=>crmEditor(newKind,null,kind==='company'?{companyId:id}:{personId:id,companyId:current.companyId})));
    detail.append(section);
  }
  if(current.companyId)related('Company',[byId.get(current.companyId)].filter(Boolean));
  if(current.personId)related('Contact',[byId.get(current.personId)].filter(Boolean));
  if(kind==='company')related('People',records.filter(r=>r.kind==='person'&&r.companyId===id),'person');
  if(kind==='list')related('Members',current.members.map(member=>byId.get(member)).filter(Boolean));
  if(kind==='company' || kind==='person'){
    related('Calls',records.filter(r=>r.kind==='call'&&(kind==='person'?r.personId===id:r.companyId===id)),'call');
    related('Lists',records.filter(r=>r.kind==='list' && r.members.includes(id)));
  }
  if(kind==='company' || kind==='person')related('Deals',records.filter(r=>r.kind==='deal'&&(kind==='person'?r.personId===id:r.companyId===id)),'deal');
  area.append(detail);
}

window.addEventListener('workspace-tool-updated',event=>{
  if(event.detail===crmStorageKey() && view==='CRM' && !activeEditor)renderCrm($('local-workspace'));
});
window.addEventListener('storage',event=>{
  if(event.storageArea===localStorage && (event.key===null || event.key===crmStorageKey()) && view==='CRM')renderCrm($('local-workspace'));
});

// Database fields and records keep stable IDs so renames never invalidate links.
const briqFieldTypes = { text:'Text', number:'Number', date:'Date', url:'URL', select:'Choice', multi:'Multiple choices', checkbox:'Checkbox', relation:'Linked record' };
function newBriqDatabase() {
  return {version:1, view:'Table', fields:[
    {id:'name', name:'Name', type:'text'},
    {id:'status', name:'Status', type:'select', options:['To do','In progress','Done']},
    {id:'date', name:'Date', type:'date'}
  ], records:[]};
}
function validBriqDatabase(data) {
  if (data?.version!==1 || !['Table','Board','Timeline'].includes(data.view) || !Array.isArray(data.fields) || !Array.isArray(data.records)) return false;
  const validId=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) && !Object.hasOwn(Object.prototype,value);
  if (data.fields[0]?.id!=='name' || data.fields[0]?.type!=='text') return false;
  if (new Set(data.fields.map(f=>f?.id)).size!==data.fields.length || new Set(data.records.map(r=>r?.id)).size!==data.records.length) return false;
  const fields=new Map();
  for(const field of data.fields) {
    if(!field || !validId(field.id) || !Object.hasOwn(briqFieldTypes,field.type) || typeof field.name!=='string' || !field.name.trim()) return false;
    if(['select','multi'].includes(field.type) && !(Array.isArray(field.options) && field.options.length && field.options.every(v=>typeof v==='string' && v.trim()) && new Set(field.options).size===field.options.length)) return false;
    if(field.type==='relation' && !validId(field.target)) return false;
    fields.set(field.id,field);
  }
  return data.records.every(row=>row && validId(row.id) && typeof row.values?.name==='string' && row.values.name.trim() &&
    Object.entries(row.values).every(([id,value])=>{
      const field=fields.get(id);
      if(!field) return false;
      if(field.type==='checkbox') return typeof value==='boolean';
      if(field.type==='number') return Number.isFinite(value);
      if(field.type==='multi')return Array.isArray(value) && value.every(v=>field.options.includes(v)) && new Set(value).size===value.length;
      if(typeof value!=='string') return false;
      if(field.type==='url'){try{return ['http:','https:'].includes(new URL(value).protocol);}catch{return false;}}
      if(field.type==='relation') return validId(value);
      if(field.type==='date') return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value));
      return field.type!=='select' || field.options.includes(value);
    }));
}
function remapBriqDatabase(data,ids) {
  return {...data,fields:data.fields.map(field=>field.type==='relation'
    ? {...field,target:ids.get(field.target) || 'unlinked'}
    : {...field})};
}
function databaseSearchText(data) {
  if (!data?.fields || !data.records) return '';
  const visible=data.fields.filter(f=>f.type!=='relation');
  return [...data.fields.map(f=>f.name),...data.records.flatMap(r=>visible.map(f=>r.values[f.id] ?? ''))].join(' ');
}
function buildDatabaseEditor(file,surface) {
  const data=structuredClone(file.content);
  const wrap=element('div','','briq-db');
  const tools=element('div','','db-tools'), tabs=element('div','','db-tabs'), actions=element('div','','db-actions');
  const listing=element('div','','db-listing');
  const search=element('input');
  search.type='search';search.placeholder='Find a record';search.setAttribute('aria-label',search.placeholder);
  const createButton=button('New record',()=>editRecord());
  const fieldButton=button('Add field',()=>editField());
  actions.append(search,fieldButton,createButton);tools.append(tabs,actions);wrap.append(tools,listing);surface.append(wrap);
  const markChanged=()=>surface.dispatchEvent(new Event('input',{bubbles:true}));
  const fieldOf=type=>data.fields.find(f=>f.type===type);
  const recordSource=field=>field.target===file.id?data:files.find(f=>f.id===field.target && !f.trash && f.type==='Database')?.content;
  function display(field,row) {
    const value=row.values[field.id];
    if(value===undefined) return '';
    if(field.type==='relation')return recordSource(field)?.records.find(r=>r.id===value)?.values.name || 'Unavailable record';
    if(field.type==='checkbox')return value?'Yes':'No';
    if(field.type==='multi')return value.join(', ');
    return String(value);
  }
  function sheet(title,makeFields,onSubmit,onDelete) {
    const dialog=element('dialog','','db-dialog');
    const panel=element('form');
    const heading=element('h2',title);dialog.setAttribute('aria-label',title);
    const controls=element('div','','db-dialog-actions');
    const cancel=button('Cancel',()=>dialog.close()),submit=element('button','Save');
    if(onDelete){
      const remove=button('Delete record',async()=>{
        if(!await workspaceConfirm('Delete this record?', 'Delete'))return;
        onDelete();dialog.close();markChanged();draw();
      });
      remove.classList.add('db-delete');controls.append(remove);
    }
    submit.type='submit';controls.append(cancel,submit);
    panel.append(heading);makeFields(panel);panel.append(controls);dialog.append(panel);document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    panel.onsubmit=e=>{e.preventDefault();if(onSubmit()){dialog.close();markChanged();draw();}};
    dialog.showModal();panel.querySelector('input,select')?.focus();
  }
  function labelInput(parent,name,input) {
    const label=element('label',name);
    input.setAttribute('aria-label',name);label.append(input);parent.append(label);
    return input;
  }
  function option(select,value,label=value) {
    const item=element('option',label);item.value=value;select.append(item);
  }
  function editField() {
    let name,type,choices,target;
    sheet('Add field',panel=>{
      name=labelInput(panel,'Field name',element('input'));name.required=true;name.maxLength=100;
      type=labelInput(panel,'Field type',element('select'));
      Object.entries(briqFieldTypes).forEach(([id,label])=>option(type,id,label));
      choices=labelInput(panel,'Choices, separated by commas',element('input'));
      target=labelInput(panel,'Linked database',element('select'));option(target,file.id,file.name+' (this database)');
      for(const db of files.filter(f=>f.type==='Database' && !f.trash && f.id!==file.id)) option(target,db.id,db.name);
      const sync=()=>{choices.parentElement.hidden=!['select','multi'].includes(type.value);choices.required=!choices.parentElement.hidden;target.parentElement.hidden=type.value!=='relation';};
      type.onchange=sync;name.oninput=()=>name.setCustomValidity('');choices.oninput=()=>choices.setCustomValidity('');sync();
    },()=>{
      const title=name.value.trim();
      if(!title || data.fields.some(f=>f.name.toLowerCase()===title.toLowerCase())) {name.setCustomValidity('Enter a unique field name.');name.reportValidity();return false;}
      const field={id:crypto.randomUUID(),name:title,type:type.value};
      if(['select','multi'].includes(field.type)) {field.options=[...new Set(choices.value.split(',').map(s=>s.trim()).filter(Boolean))];if(!field.options.length){choices.setCustomValidity('Enter at least one choice.');choices.reportValidity();return false;}}
      if(field.type==='relation')field.target=target.value;
      data.fields.push(field);return true;
    });
  }
  function editRecord(row,defaults={}) {
    const values=row?.values || defaults, inputs=new Map();
    sheet(row?'Edit record':'New record',panel=>{
      for(const field of data.fields) {
        const enumType=['select','multi','relation'].includes(field.type);
        const input=element(enumType?'select':'input');
        if(enumType) {
          if(field.type==='multi')input.multiple=true;else option(input,'','—');
          if(field.type!=='relation') field.options.forEach(v=>option(input,v));
          else {
            const targets=recordSource(field)?.records || [];
            for (const r of targets) option(input,r.id,r.values.name);
            if(values[field.id] && !targets.some(r=>r.id===values[field.id]))option(input,values[field.id],'Unavailable record');
          }
        }else{input.type=field.type;if(field.type==='number')input.step='any';}
        if(field.type==='checkbox')input.checked=Boolean(values[field.id]);
        else if(field.type==='multi')for(const option of input.options) option.selected=(values[field.id] || []).includes(option.value);
        else input.value=values[field.id] ?? '';
        if(field.type==='url'){input.pattern='https?://.+';input.title='Enter a full http or https URL.';}
        if(field.id==='name'){input.required=true;input.pattern='.*\\S.*';}
        labelInput(panel,field.name,input);inputs.set(field.id,input);
      }
    },()=>{
      const updated={};
      for(const field of data.fields){const input=inputs.get(field.id);if(field.type==='checkbox')updated[field.id]=input.checked;else if(field.type==='multi')updated[field.id]=[...input.selectedOptions].map(option=>option.value);else if(input.value.trim())updated[field.id]=field.type==='number'?input.valueAsNumber:input.value.trim();}
      if(row)row.values=updated;else data.records.push({id:crypto.randomUUID(),values:updated});return true;
    },row?()=>{data.records=data.records.filter(item=>item.id!==row.id);}:null);
  }
  function card(row){const node=button(row.values.name,()=>editRecord(row),'db-card');return node;}
  function draw() {
    tabs.replaceChildren();listing.replaceChildren();
    for(const mode of ['Table','Board','Timeline']){
      const t=button(mode,()=>{data.view=mode;markChanged();draw();});t.setAttribute('aria-pressed',String(data.view===mode));tabs.append(t);
    }
    const query=search.value.trim().toLowerCase();
    const rows=data.records.filter(row=>!query||data.fields.some(f=>display(f,row).toLowerCase().includes(query)));
    if(data.view==='Table'){
      const table=element('table');const head=table.createTHead().insertRow();
      for(const field of data.fields){
        const header=element('th');
        const rename=button(field.name,async()=>{
          const next=(await workspacePrompt('Rename field',field.name))?.trim();
          if(!next || next===field.name)return;
          if(data.fields.some(f=>f!==field && f.name.toLowerCase()===next.toLowerCase())){await workspaceAlert('A field already uses this name.');return;}
          field.name=next;markChanged();draw();
        });
        rename.title='Rename '+field.name;header.append(rename);head.append(header);
      }
      const body=table.createTBody();
      for(const row of rows){const tr=body.insertRow();for(const field of data.fields){const cell=tr.insertCell();if(field.id==='name')cell.append(card(row));else cell.textContent=display(field,row);}}
      const compact=element('div','','db-record-list');
      compact.setAttribute('aria-label','Records');
      for(const row of rows){
        const open=button('',()=>editRecord(row),'db-compact-record');
        open.append(element('strong',row.values.name));
        const fields=[fieldOf('select'),fieldOf('date')].filter(Boolean);
        const subtitle=fields.map(f=>display(f,row)).filter(Boolean).join(' · ');
        if(subtitle)open.append(element('small',subtitle));
        compact.append(open);
      }
      listing.append(table,compact);
    }else{
      const board=data.view==='Board', field=fieldOf(board?'select':'date');
      if(!field){listing.append(element('p',board?'Add a choice field to group records.':'Add a date field to place records on the timeline.'));return;}
      const keys=board?[...field.options]:[...new Set(rows.map(r=>r.values[field.id]).filter(Boolean))].sort();
      if(rows.some(r=>!r.values[field.id]))keys.push('');
      const groups=element('div','',board?'db-board':'db-timeline');
      for(const key of keys){
        const section=element('section');const group=rows.filter(r=>(r.values[field.id] || '')===key);
        const heading=element('h3',key || (board?'Unassigned':'No date'));heading.append(element('small',String(group.length)));
        section.append(heading,...group.map(card));if(board)section.append(button('Add record',()=>editRecord(null,key?{[field.id]:key}:{}),'db-add-record'));groups.append(section);
      }
      listing.append(groups);
    }
    if(!rows.length)listing.append(element('p',query?'No matching records.':'No records yet.','db-empty'));
  }
  search.oninput=e=>{e.stopPropagation();draw();};draw();
  return ()=>data;
}

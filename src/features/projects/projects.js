const projectStages=['To do','In progress','Done'];
const taskPriorities=['Low','Medium','High','Urgent'];
function taskPriorityField(form,value='') {
  const control=field('Priority','select','',form);
  control.add(new Option('No priority',''));
  for(const name of taskPriorities)control.add(new Option(name));
  control.value=value;
  return control;
}

function projectWorkflowDialog() {
  if (!closeEditor(projectWorkflowDialog)) return;
  const parent = folder && files.find(item => item.id === folder && !item.trash);
  const inProject = parent?.type === 'Folder';
  const dialog = $('file-action-dialog'), form = element('form', '', 'workflow-builder');
  $('file-action-title').textContent = 'Build workflow';
  const name = field(inProject ? 'Workflow name' : 'Folder name', 'input', '', form);
  name.required = true;
  name.maxLength = 120;
  const purpose = field('Objective (optional)', 'textarea', '', form);
  purpose.rows = 2;
  purpose.maxLength = 1500;
  const source = field('Collect data in', 'select', '', form);
  source.add(new Option('Form linked to Sheets', 'form'));
  source.add(new Option('Editable worksheet', 'sheet'));
  const autoTaskLabel = element('label'), autoTask = element('input');
  autoTask.type = 'checkbox';
  autoTaskLabel.append(autoTask, 'Create a task for each saved response');
  form.append(autoTaskLabel);
  source.onchange = () => { autoTaskLabel.hidden = source.value !== 'form'; };
  const schema = element('fieldset'), rows = element('div');
  schema.append(element('legend', 'Fields'), rows);
  const group = element('select'), total = element('select');
  const fields = [];
  function updateChoices() {
    const previousGroup = group.value, previousTotal = total.value;
    group.replaceChildren();
    total.replaceChildren(new Option('Count records', ''));
    for (const item of fields) {
      const label = item.name.value.trim() || 'Unnamed field';
      group.add(new Option(label, item.id));
      if (item.type.value === 'number') total.add(new Option('Sum of ' + label, item.id));
    }
    if (fields.some(f => f.id === previousGroup)) group.value = previousGroup;
    if (fields.some(f => f.id === previousTotal && f.type.value === 'number')) total.value = previousTotal;
    add.disabled = fields.length >= 32;
    fields.forEach(item => { item.remove.disabled = fields.length === 1; });
  }
  function addField(label = '', kind = 'text') {
    const id = crypto.randomUUID(), row = element('div', '', 'workflow-field');
    const input = field('Field name', 'input', label, row);
    input.required = true;
    input.maxLength = 80;
    const type = field('Field type', 'select', '', row);
    for (const [key, text] of [['text','Text'], ['number','Number'], ['date','Date']]) type.add(new Option(text, key));
    type.value = kind;
    const remove = ribbonTool('Remove field', 'close', () => {
      fields.splice(fields.findIndex(item => item.id === id), 1);
      row.remove();
      updateChoices();
    });
    row.append(remove);
    rows.append(row);
    fields.push({id, name:input, type, remove});
    input.oninput = type.onchange = updateChoices;
    updateChoices();
    return input;
  }
  const add = button('Add field', () => addField().focus());
  schema.append(add);
  form.append(schema);
  addField('Category');
  addField('Amount', 'number');
  total.value = fields[1].id;
  const options = element('div', '', 'template-filters');
  for (const [label, select] of [['Group report by', group], ['Report measure', total]]) {
    const wrapper = element('label', label);
    select.setAttribute('aria-label', label);
    wrapper.append(select);
    options.append(wrapper);
  }
  form.append(options);
  const companions = element('fieldset');
  companions.append(element('legend', 'Include in folder'));
  const extras = new Map();
  for (const [type, label] of [['Doc','Project brief'], ['Slide','Review slides'], ['Note','Decision log']]) {
    const wrapper = element('label'), check = element('input');
    check.type = 'checkbox';
    check.checked = true;
    wrapper.append(check, label);
    companions.append(wrapper);
    extras.set(type, check);
  }
  const status = element('p');
  status.setAttribute('role', 'status');
  form.addEventListener('input', () => { status.textContent = ''; });
  const actions = element('div', '', 'actions');
  actions.append(element('button', 'Build workflow', 'primary'), button('Cancel', () => dialog.close()));
  const preview=element('p');const updatePreview=()=>{preview.textContent='When '+(source.value==='form'?'a response is submitted':'worksheet data changes')+', the folder links the worksheet and report. Included files: '+[...extras].filter(([,c])=>c.checked).map(([k])=>k).join(', ')+'.'};form.addEventListener('change',updatePreview);updatePreview();form.append(companions,preview,status,actions);
  form.onsubmit = event => {
    event.preventDefault();
    const title = name.value.trim();
    if (!title) { name.focus(); return; }
    if (parent && !files.some(f => f.id === parent.id && !f.trash)) {
      status.textContent = 'This folder is no longer available.';
      return;
    }
    const labels = new Set(source.value === 'form' ? ['submitted', 'score', 'possible points'] : []);
    const definitions = [];
    for (const item of fields) {
      const label = item.name.value.trim(), key = label.toLowerCase();
      if (!label || labels.has(key) || /^[=+@-]/.test(label)) {
        status.textContent = !label ? 'Enter a name for each field.' : labels.has(key)
          ? '“' + label + '” is already used as a heading. Choose another field name.'
          : 'Field names cannot start with a formula operator.';
        item.name.focus();
        return;
      }
      labels.add(key);
      definitions.push({id:item.id, label, type:item.type.value, required:false, options:[]});
    }
    const project = inProject ? files.find(f => f.id === parent.id) : create('Folder', title);
    const input = definitions.find(f => f.id === group.value);
    const metric = definitions.find(f => f.id === total.value);
    const spec = {title, purpose:purpose.value.trim(), definitions, group:input.label, metric:metric?.label,
      collectForm:source.value === 'form', responseTasks:autoTask.checked, extras:new Set([...extras].filter(([,check]) => check.checked).map(([type]) => type))};
    const {children, tasks} = buildProjectWorkflow(project, spec);
    const siblings = files.filter(f => !f.trash && f.parent === (inProject ? project.id : project.parent));
    const names = new Set((inProject ? children : [project]).map(f => f.name.toLowerCase()));
    if (siblings.some(f => names.has(f.name.toLowerCase()))) {
      status.textContent = 'That name is already in use here. Choose another name.';
      name.focus();
      return;
    }
    const updated = {...project, tasks:[...(project.tasks || []), ...tasks], updated:Date.now()};
    const next = inProject ? files.map(f => f.id === project.id ? updated : f) : [...files, updated];
    if (!save([...next, ...children])) return;
    dialog.close();
    navigate('Home', project.id);
  };
  $('file-action-body').replaceChildren(form);
  dialog.showModal();
  name.focus();
}

function buildProjectWorkflow(project, {title, purpose, definitions, group, metric, collectForm, responseTasks, extras}) {
  const children = [], tasks = [];
  function add(type, label, content) {
    const file = {...create(type, title + ' · ' + label, content), parent:project.id};
    children.push(file);
    return file;
  }
  function task(title, file) {
    tasks.push({id:crypto.randomUUID(), title, workedAt:Date.now(), status:projectStages[0], assignee:'', due:'', description:'', fileId:file.id});
  }
  const labels = definitions.map(f => f.label);
  const input = collectForm && add('Form', 'Intake', {description:purpose, questions:labels, fields:definitions, responses:[]});
  if (input && responseTasks) input.content.createResponseTasks = true;
  const tab = input ? 'Responses' : 'Data';
  const headers = input ? formResponseRows([], definitions)[0] : labels;
  const worksheet = {name:tab, rows:[headers]};
  if (!input) {
    worksheet.widths = headers.map(label => Math.max(18, label.length + 4));
    worksheet.columnFormats = definitions.map(f => ({text:'Text', number:'General', date:'Date'})[f.type]);
    worksheet.styles = Object.fromEntries(headers.map((_,i) => [columnName(i)+'1',
      {bold:true, font:'Arial', size:11, fill:'#202020', color:'#F5F5F5'}]));
  }
  const sheet = add('Sheet', tab, {worksheets:[worksheet]});
  if (input) sheet.responseSourceForm = input.id;
  const report = newChartReport();
  Object.assign(report, chartDataset([headers], {allowEmpty:true}), {
    source:{name:sheet.name, sheetId:sheet.id, tab, stamp:String(sheet.updated)}, refreshSeconds:30
  });
  const page = report.pages[0];
  page.name = 'Overview';
  page.visuals.push({...newReportVisual(report, 'column'), x:group, y:metric || '', aggregate:metric ? 'Sum' : 'Count'});
  const chart = add('Chart', 'Report', report);
  task(input ? 'Collect responses' : 'Enter data', input || sheet);
  task('Review the report', chart);
  if (extras.has('Doc')) {
    const brief = add('Doc', 'Brief', {html:'<h1>' + xml(title) + '</h1>' +
      (purpose ? '<h2>Objective</h2><p>' + xml(purpose).replaceAll('\n','<br>') + '</p>' : '') +
      '<h2>Data collection</h2><p>' + xml(sheet.name) + '</p><ul>' +
      definitions.map(f => '<li>' + xml(f.label) + ' (' + f.type + ')</li>').join('') + '</ul>'});
    brief.documentPageColor = '000000';
    task('Review the brief', brief);
  }
  if (extras.has('Slide')) {
    const style = {background:'000000', color:'F5F5F5', accent:'BDBDBD', font:'Arial'};
    const slides = add('Slide', 'Review', [[title, purpose, 'cover', '', style],
      ['Measurement plan', (metric ? 'Sum of ' + metric : 'Record count') + ' by ' + group, 'standard', '', style]]);
    task('Prepare the review', slides);
  }
  if (extras.has('Note')) {
    const note = add('Note', 'Decisions', '');
    note.note = {fileIds:[sheet.id, chart.id], items:[], labels:[]};
    task('Record decisions', note);
  }
  return {children, tasks};
}

function renderProjectBoard(project) {
  const board=element('section','','project-board');
  if(project.planningPack===1)board.append(planningProjectHome(project));
  board.setAttribute('aria-label','Folder task board');
  const bar=element('header');bar.append(element('h2','Tasks'),pageCreate('Add task','form',()=>projectTaskDialog(project)),ribbonTool('Export folder tasks','export',()=>chartExportCsv(project.name+' tasks',[['Folder','Task','Status','Assignee','Due date','Description','Priority'],...(project.tasks || []).map(t=>[project.name,t.title,t.status,t.assignee || '',t.due || '',t.description || '',t.priority || ''])])));
  bar.append(ribbonTool('Import folder tasks','import',()=>importProjectsCsv(project)));
  const lanes=element('div','','project-lanes');
  let dragging=null;
  for(const stage of projectStages) {
    const lane=element('section','','project-lane');lane.setAttribute('aria-label',stage);
    lane.ondragover=event=>{
      if(dragging && dragging.status!==stage){event.preventDefault();event.dataTransfer.dropEffect='move';}
    };
    lane.ondrop=event=>{
      if(!dragging || dragging.status===stage)return;
      event.preventDefault();
      const source=dragging;
      dragging=null;
      const current=files.find(file=>file.id===project.id && !file.trash);
      const latest=current?.tasks?.find(task=>task.id===source.id);
      if(!latest || latest.status!==source.status){workspaceAlert('This task changed. Reopen the board to see its current status.');return;}
      save(files.map(file=>file.id===project.id?{...file,updated:Date.now(),tasks:file.tasks.map(task=>
        task.id===source.id?{...task,status:stage,workedAt:Date.now()}:task)}:file));
    };
    const tasks=(project.tasks || []).filter(task=>task.status===stage);
    lane.append(element('h3',stage+' · '+tasks.length));
    for(const task of tasks) {
      const row=element('article');
      row.draggable=true;
      row.ondragstart=event=>{
        if(event.target!==row)return;
        dragging=task;
        event.dataTransfer.effectAllowed='move';
        event.dataTransfer.setData('text/plain',task.title);
      };
      row.ondragend=()=>{dragging=null;};
      row.append(button(task.title,()=>projectTaskDialog(project,task),'task-title'));
      if(checklistProgress(task))row.append(element('small',checklistProgress(task)));
      if(task.assignee || task.due || task.priority) row.append(element('small',[task.priority,task.assignee,task.due].filter(Boolean).join(' · ')));
      const file=files.find(item=>item.id===task.fileId && !item.trash);
      if(file) row.append(ribbonTool('Open '+file.name,'link',()=>openWorkspaceFile(file),true));
      lane.append(row);
    }
    lanes.append(lane);
  }
  board.append(bar,lanes);return board;
}
function taskChecklist(task){
  return Array.isArray(task?.checklist)?task.checklist.filter(item=>item && typeof item.title==='string'):[];
}
function checklistProgress(task){
  const items=taskChecklist(task);
  return items.length?items.filter(item=>item.done).length+' / '+items.length+' checklist items':'';
}
function editTaskChecklist(form,task){
  const fieldset=element('fieldset','','task-checklist'),legend=element('legend','Checklist');
  const rows=element('div'),add=button('Add checklist item',()=>append({id:crypto.randomUUID(),title:'',done:false},true));
  fieldset.append(legend,rows,add);form.append(fieldset);
  function append(item,focus){
    const row=element('div','','task-checklist-row'),checked=element('input'),title=element('input');
    row.dataset.id=item.id;checked.type='checkbox';checked.checked=Boolean(item.done);
    title.maxLength=300;title.value=item.title;title.placeholder='Checklist item';title.ariaLabel='Checklist item';
    checked.ariaLabel='Complete '+(item.title||'checklist item');
    title.oninput=()=>{checked.ariaLabel='Complete '+(title.value.trim()||'checklist item');};
    title.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(title.value.trim())add.click();}};
    row.append(checked,title,ribbonTool('Remove checklist item','trash',()=>{row.remove();add.focus();}));
    rows.append(row);if(focus)title.focus();
  }
  for(const item of taskChecklist(task))append(item,false);
  return ()=>Array.from(rows.children).map(row=>({id:row.dataset.id,title:row.children[1].value.trim(),done:row.children[0].checked})).filter(item=>item.title);
}
function suggestOrganizationMembers(input){
  if(!activeOrganization)return;
  const options=element('datalist');
  options.id='members-'+crypto.randomUUID();
  for(const member of activeOrganization.members.filter(m=>m.accepted)){
    options.append(new Option(member.email,member.email));
  }
  input.setAttribute('list',options.id);
  input.parentElement.append(options);
  input.title='Shared with '+activeOrganization.name;
}
function projectTaskDialog(project,task,onSave) {
  if(!requireWorkspaceEdit('folders'))return;
  const dialog=$('file-action-dialog');
  $('file-action-title').textContent=task?'Edit task':'New task';
  const form=element('form'),title=field('Task name','input',task?.title || '',form);
  title.required=true;title.maxLength=300;
  const richTask=task?.descriptionHtml!==undefined;
  const desc=richTask?null:field('Description','textarea',task?.description || '',form);
  const assignee=field('Assignee','input',task?.assignee || '',form);
  suggestOrganizationMembers(assignee);
  const due=field('Due date','input','',form);due.type='date';due.value=task?.due || '';
  const priority=taskPriorityField(form,task?.priority);
  const stage=field('Status','select','',form);
  for(const name of projectStages) stage.add(new Option(name,name));stage.value=task?.status || projectStages[0];
  const checklist=editTaskChecklist(form,task);
  const linked=field('Linked file','select','',form);linked.add(new Option('Choose a file',''));
  for(const file of files.filter(f=>!f.trash && !isContainer(f)).sort((a,b)=>a.name.localeCompare(b.name)))
    linked.add(new Option(file.name+' · '+file.type,file.id));
  linked.value=task?.fileId || '';
  const status=element('p');status.setAttribute('role','status');
  function commit(change) {
    const current=files.find(f=>f.id===project.id && !f.trash);
    if(!current || task && JSON.stringify(current.tasks?.find(t=>t.id===task.id))!==JSON.stringify(task)) {
      status.textContent='This task changed. Reopen the board to edit its latest version.';return false;
    }
    const list=current.tasks || [];
    const tasks=task ? list.flatMap(t=>t.id===task.id?(change?[change]:[]):[t]) : [...list,change];
    if(!save(files.map(f=>f.id===current.id?{...f,tasks,updated:Date.now()}:f),{background:Boolean(onSave),userInitiated:true}))return false;
    const retained=new Set(change?.attachments?.map(file=>file.key));
    deleteTaskAttachments((task?.attachments || []).filter(file=>!retained.has(file.key)));
    dialog.close();
    onSave?.();
    return true;
  }
  const actions=element('div','','actions');
  actions.append(element('button','Save task','primary'),button('Cancel',()=>dialog.close()));
  if(task?.source)actions.append(button('Open source',()=>visitTaskSource(task.source)));
  if(task) actions.append(button('Delete task',async()=>{if(await workspaceConfirm('Delete this task?', 'Delete task'))commit(null);}));
  form.append(status,actions);
  const composition=richTask?taskComposeContent(form,actions,task):null;
  form.onsubmit=e=>{
    e.preventDefault();if(!title.value.trim())return title.focus();
    void saveTaskComposition(form,composition,content=>commit({
      ...task,id:task?.id || crypto.randomUUID(),title:title.value.trim(),description:desc?.value.trim() || '',...content,
      assignee:assignee.value.trim(),due:due.value,status:stage.value,workedAt:Date.now(),priority:priority.value,
      fileId:linked.value || null,checklist:checklist()
    }));
  };
  $('file-action-body').replaceChildren(form);dialog.showModal();title.focus();
}

function importProjectsCsv(target) {
  const headers = ['Folder','Task','Status','Assignee','Due date','Description','Priority'];
  importCsvDialog(target?'Import folder tasks':'Import folders',target
    ? 'Tasks are added to '+target.name+'. Use the Task column for task names.'
    : 'Use one row per task. Matching folder names receive new tasks. Leave Task empty to create an empty folder.',
    [headers,[target?.name || 'Launch plan','Review design','In progress','','','','High']],rows=>{
      const batch=rows.map((row,i)=>{
        const name=target?.name || row.folder || row.project, title=row.task || '';
        if (!name || (target && !title)) throw Error('Row '+(i+2)+' needs a '+(target?'Task':'Folder')+' value.');
        const stage=projectStages.find(s=>s.toLowerCase()===(row.status || 'To do').toLowerCase());
        if (!stage) throw Error('Row '+(i+2)+' has an unknown status. Use To do, In progress or Done.');
        const priority=taskPriorities.find(name=>name.toLowerCase()===row.priority?.toLowerCase()) || '';
        if(row.priority && !priority)throw Error('Row '+(i+2)+' has an unknown priority. Use Low, Medium, High, or Urgent.');
        const due=row['due date'] || '';
        if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0,10)!==due)) throw Error('Row '+(i+2)+' needs a valid YYYY-MM-DD date.');
        if(title.length>300) throw Error('Row '+(i+2)+' exceeds the 300-character task title limit.');
        return {name,task:title?{title,status:stage,priority,due,assignee:row.assignee || '',description:row.description || '',fileId:null}:null};
      });
      return ()=>{
        const next=[...files];
        for(const {name,task} of batch){
          const matches=next.filter(f=>f.type==='Folder' && !f.trash && (target?f.id===target.id:f.name.toLowerCase()===name.toLowerCase()));
          if(matches.length>1)throw Error('Several folders are named '+name+'. Open the intended folder and import its tasks there.');
          if(target && !matches.length)throw Error('This folder is no longer available.');
          let project=matches[0];
          if(!project){project=create('Folder',name);next.push(project);}
          if(task && !(project.tasks || []).some(t=>['title','status','due','assignee','description'].every(key=>(t[key] || '')===task[key]))){
            next[next.indexOf(project)]={...project,updated:Date.now(),tasks:[...(project.tasks || []),{...task,id:crypto.randomUUID(),workedAt:Date.now()}]};
          }
        }
        if(!save(next))throw Error('Could not save the imported folders.');
      };
    });
}

function taskDescriptionContent(html){
  const content=documentContent({content:{html}},{mailFormatting:true});
  for(const link of content.querySelectorAll('a[href]')){
    link.target='_blank';link.rel='noopener noreferrer';
  }
  return content;
}

function taskComposeContent(form,actions,task){
  const body=element('div','','task-compose-content');
  const editor=composeRichText('Description',task?.description || '',null,{compact:true});
  editor.rich.dataset.placeholder='Add a description…';
  if(task?.descriptionHtml){
    editor.rich.replaceChildren(...taskDescriptionContent(task.descriptionHtml).childNodes);
  }
  const upload=element('input');upload.type='file';upload.multiple=true;
  upload.setAttribute('aria-label','Attachment files');
  const attachments=[...(task?.attachments || [])];
  const list=element('div','','task-compose-attachments');
  const status=element('p','','task-compose-status');status.setAttribute('role','status');
  const tools=element('div','','task-compose-tools');
  body.append(editor.rich,editor.bar,upload,list,tools,status);
  form.insertBefore(body,actions);
  composeTools(body,tools,editor,upload);
  actions.append(...tools.children);
  tools.remove();
  function draw(){
    list.replaceChildren(...attachments.map((file,index)=>{
      const part=file.key?{...file,load:()=>readOfficeRevision(file.key)}:file;
      return scoutAttachmentViews.fileChip(part,()=>{
        attachments.splice(index,1);status.textContent='';draw();
      });
    }));
  }
  upload.onchange=()=>{
    const added=[...upload.files];upload.value='';
    if(!validComposeAttachments(attachments,added)){status.textContent=composeAttachmentLimit;return;}
    attachments.push(...added);status.textContent='';draw();
  };
  draw();
  return {editor,attachments,status};
}

function deleteTaskAttachments(attachments){
  for(const {key} of attachments)removeUnusedOfficeBlob(key).catch(console.error);
}

async function saveTaskComposition(form,composition,commit){
  if(!composition)return commit({});
  if(form.inert)return;
  const {editor,attachments,status}=composition;
  const added=[];
  let saved=false;
  form.inert=true;status.textContent='';
  try{
    const description=editor.rich.innerText.trim();
    const descriptionHtml=description?taskDescriptionContent(editor.rich.innerHTML).innerHTML:'';
    const stored=[];
    for(const file of attachments){
      if(file.key){stored.push(file);continue;}
      const record={key:crypto.randomUUID(),name:file.name,size:file.size};
      added.push(record);
      await writeOfficeRevision(record.key,file);
      stored.push(record);
    }
    if(form.isConnected && form.closest('dialog')?.open){
      saved=commit({description,descriptionHtml,attachments:stored});
    }
  }catch(error){
    status.textContent=error.message || 'Could not save task attachments.';
  }finally{
    if(!saved)deleteTaskAttachments(added);
    form.inert=false;
  }
}

function sourceTaskDialog(source, bucket) {
  if(!requireWorkspaceEdit('folders'))return;
  const dialog=$('file-action-dialog');
  if(dialog.open)dialog.close();
  $('file-action-title').textContent=source?'Create linked task':bucket==='Backlog'?'New backlog task':bucket==='Queue'?'New queued task':'New task';
  const form=element('form'),title=field('Task','input',source?.name||'',form);
  title.required=true;
  const project=field('Folder','select','',form);
  for(const f of files.filter(f=>f.type==='Folder'&&!f.trash)){
    const path=[f.name],seen=new Set([f.id]);
    let ancestor=files.find(item=>item.id===f.parent&&!item.trash);
    while(ancestor&&!seen.has(ancestor.id)){
      path.unshift(ancestor.name);seen.add(ancestor.id);
      ancestor=files.find(item=>item.id===ancestor.parent&&!item.trash);
    }
    project.add(new Option(path.join(' / '),f.id));
  }
  project.add(new Option('New folder',''));
  if(folder && [...project.options].some(option=>option.value===folder))project.value=folder;
  const newName=field('New folder name','input','',form);
  function toggle(){newName.parentElement.hidden=!!project.value;newName.required=!project.value}
  project.onchange=toggle;toggle();
  const owner=field('Assignee','input','',form),due=field('Due date','input','',form);due.type='date';
  suggestOrganizationMembers(owner);
  const priority=taskPriorityField(form);
  let composition;
  if(source){
    form.append(element('p','Source · '+source.name),element('button','Create task','primary'));
  }else{
    form.classList.add('task-compose');
    title.placeholder='Task name';
    newName.placeholder='Folder name';
    owner.placeholder='Add assignee';
    for(const select of [project,priority])select.parentElement.append(outlineIcon('chevronDown'));

    const createTask=element('button','Create');
    createTask.type='submit';
    createTask.value=bucket || '';
    const {trigger,panel}=libraryPopup('Create options','chevronDown','start');
    for(const [label,icon] of taskCreateChoices){
      const option=element('button',label);
      option.type='submit';
      option.value=label==='Task'?'':label;
      option.prepend(outlineIcon(icon));
      option.addEventListener('click',()=>panel.hidePopover());
      panel.append(option);
    }
    const actions=element('div','','task-compose-actions');
    const split=element('div','','task-compose-create');
    split.append(createTask,trigger,panel);
    actions.append(split);
    form.append(actions);
    composition=taskComposeContent(form,actions);
  }
  form.onsubmit=e=>{e.preventDefault();if(!title.value.trim())return;
    const destination=source?bucket:(e.submitter?.value ?? bucket);
    void saveTaskComposition(form,composition,content=>{
      const p=project.value?files.find(f=>f.id===project.value&&!f.trash):create('Folder',newName.value.trim());if(!p||!p.name)return false;
      const task={id:crypto.randomUUID(),title:title.value.trim(),description:'',...content,assignee:owner.value.trim(),due:due.value,priority:priority.value,status:'To do',workedAt:Date.now(),...(destination && {bucket:destination}),source,fileId:source?.kind==='file'?source.id:null};
      const next={...p,updated:Date.now(),tasks:[...(p.tasks||[]),task]};
      if(!save(project.value?files.map(f=>f.id===p.id?next:f):[...files,next]))return false;
      if(destination || !source){taskListScope=destination || 'Stream';taskAccountScope=new Set();}
      dialog.close();navigate('Tasks');
      return true;
    });
  };
  $('file-action-body').replaceChildren(form);dialog.showModal();title.focus()
}
function visitTaskSource(source){
  const dialog=$('file-action-dialog');if(dialog.open)dialog.close();
  if(source.kind==='message'){navigate('Messages');$('local-workspace').dispatchEvent(new CustomEvent('preview-open-message',{detail:source}));return}
  if(source.kind==='mail')return readCloudMail(source.provider,{id:source.id},render);
  const record=source.kind==='record'?workspaceRecords.find(r=>r.id===source.id):null;
  const file=source.kind==='file'?files.find(f=>f.id===source.id&&!f.trash):null;
  if(record)return editRecord(record);if(file)return openWorkspaceFile(file);
  workspaceAlert('The original item is no longer available.')
}
const taskNavigation=[
  ['Stream','form'],['Pinned','pin'],['Starred','star'],
  ['Queue','recent'],['Active','play'],['Completed','checkboxField'],['Backlog','taskBacklog'],
  ['Archive','archive'],['Trash','trash'],['Tags','tag']
];
const taskIcons={...Object.fromEntries(taskNavigation),Unstarted:'taskUnstarted'};
const taskCreateChoices=[['Task','form'],['Backlog',taskIcons.Backlog],['Queue',taskIcons.Queue]];
const taskAccounts=[
  ['google-tasks','Google Tasks','tasks.google.com'],['linear','Linear','linear.app'],
  ['jira','Jira','atlassian.com'],['monday','Monday','monday.com']
];
const taskListViews=[...taskNavigation.map(([name])=>name),'Open','My tasks','Today','Upcoming','All'];
let taskListScope='Stream',taskAccountScope=new Set();

function taskAccountIcon(domain){
  const icon=element('img','','task-account-icon');
  icon.alt='';icon.src=workspaceAppIcons[domain];
  return icon;
}

function changeTaskNavigation(scope,account){
  taskListScope=scope;
  taskAccountScope=account;
  $('local-workspace').querySelector('.drive-task-controls')?.dispatchEvent(new Event('task-navigation'));
  window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Tasks'}));
}

function taskParts(task){
  return Array.isArray(task.parts)?task.parts:[];
}

function taskStatusLabel(task){
  return task.status==='Done'?'Completed':task.status==='In progress'?'Active':
    ['Queue','Backlog'].includes(task.bucket)?task.bucket:'Unstarted';
}

function taskAssigneeInitials(name){
  const parts=name?.trim().split(/\s+/).filter(Boolean) || [];
  return (parts.length===1 ? Array.from(parts[0]).slice(0,2) : parts.slice(0,2).map(part=>Array.from(part)[0])).join('').toUpperCase() || '—';
}

function taskPartRequirements(part,tasks){
  const requirements=taskChecklist(part);
  const linkedTasks=Array.isArray(part.taskIds)?part.taskIds:[];
  for(const id of new Set(linkedTasks)){
    const linked=tasks.find(item=>item.id===id && !item.trash);
    if(linked)requirements.push({id:'linked-task:'+id,title:linked.title,done:linked.status==='Done'});
  }
  return requirements;
}

function taskDetailPage(project,task,{back,refresh,openParts}){
  const detail=element('section','','task-inspector');
  const section=element('div','','task-detail-layout');
  const left=element('div','','task-detail-main');
  const right=element('aside','','task-detail-parts');

  function update(change,{redraw=true}={}){
    const current=files.find(file=>file.id===project.id && !file.trash);
    const entry=current?.tasks?.find(item=>item.id===task.id && !item.trash);
    if(!entry)return false;
    const updated=change(entry,current.tasks);
    if(!updated)return false;
    const tasks=current.tasks.map(item=>item===entry?{...updated,workedAt:Date.now()}:item);
    const next=files.map(file=>file===current?{...file,tasks,updated:Date.now()}:file);
    if(!save(next,{background:true,userInitiated:true}))return false;
    if(redraw)refresh();
    return true;
  }

  const name=task.assignee?.trim();
  const assignee=libraryPopup(name?'Assignee: '+name:'Unassigned',element('span',taskAssigneeInitials(name),'task-row-assignee'));
  assignee.trigger.classList.add('task-detail-assignee');
  assignee.panel.append(element('p',name || 'Unassigned','task-detail-assignee-name'));
  const edit=()=>{
    const current=files.find(file=>file.id===project.id && !file.trash);
    const entry=current?.tasks?.find(item=>item.id===task.id);
    if(entry)projectTaskDialog(current,entry,refresh);
  };
  const [more,menu]=toolbarMore('Task options',[
    ['Edit task',edit],
    [task.status==='Done'?'Reopen task':'Mark done',()=>update(current=>({...current,status:current.status==='Done'?'To do':'Done'}))]
  ]);
  if(task.source)menu.append(button('Open source',()=>{menu.hidePopover();visitTaskSource(task.source);}));
  const header=element('header','','task-inspector-heading');
  const title=element('h2',task.title);
  title.tabIndex=-1;
  const titleGroup=element('div','','task-detail-heading-title');
  titleGroup.append(ribbonTool('Close task details','back',back),title);
  const tools=element('div','','task-detail-heading-actions');
  tools.append(assignee.trigger,assignee.panel,more,menu);
  header.append(titleGroup,tools);

  const location=button('Folder',()=>navigate('Home',project.id),'drive-task-project');
  location.title=project.name;
  location.prepend(outlineIcon('folder'));
  const statusLabel=taskStatusLabel(task);
  const status=element('span',statusLabel,'task-row-status');
  status.dataset.status=statusLabel;
  const meta=element('div','','task-detail-meta');
  const due=task.due
    ? element('time','Due '+calendarDate(task.due).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}),'task-detail-due')
    : element('span','No due date');
  if(task.due){
    due.dateTime=task.due;
    due.dataset.status=statusLabel;
  }
  due.prepend(outlineIcon('calendar'));
  const priority=element('span',task.priority?task.priority+' priority':'No priority');
  priority.prepend(outlineIcon('tag'));
  meta.append(location,status,due,priority);
  const summary=element('section','','task-detail-summary');
  summary.append(element('h4','Summary'));
  if(task.descriptionHtml){
    const description=taskDescriptionContent(task.descriptionHtml);
    description.className='task-rich-description';
    summary.append(description);
  }else summary.append(element('p',task.description || 'No summary yet.'));
  left.append(element('h3',project.name,'task-detail-project-name'),meta,summary);
  const attachments=attachmentCards(task.attachments || [],file=>readOfficeRevision(file.key));
  if(attachments)left.append(attachments);

  const parts=taskParts(task);
  const partsHeader=element('div','','task-parts-heading');
  async function ask(label,value=''){
    return (await workspacePrompt(label,value))?.trim().slice(0,300);
  }
  const addPart=ribbonTool('Add part','plus',async()=>{
    const title=await ask('Part name');
    if(!title)return;
    const id=crypto.randomUUID();
    openParts.add(id);
    update(entry=>({...entry,parts:[...taskParts(entry),{id,title,checklist:[]}]}));
  });
  const [partsMore,partsMenu]=toolbarMore('Parts options',[
    ['Expand all',()=>setPartsExpanded(true)],
    ['Collapse all',()=>setPartsExpanded(false)]
  ]);
  const partsActions=element('div','','task-parts-actions');
  partsActions.append(addPart,partsMore,partsMenu);
  partsHeader.append(element('h3','Parts'),partsActions);
  right.append(partsHeader);

  function setPartsExpanded(expanded){
    for(const part of right.querySelectorAll('.task-part')){
      part.open=expanded;
      if(expanded)openParts.add(part.dataset.partId);
      else openParts.delete(part.dataset.partId);
    }
  }

  function showPart(part,index,legacy=false){
    const group=element('details','','task-part');
    group.dataset.partId=part.id;
    group.open=openParts.has(part.id);
    group.ontoggle=()=>group.open?openParts.add(part.id):openParts.delete(part.id);
    const label=element('summary');
    label.append(element('span',String(index+1),'task-part-number'),element('span',part.title),outlineIcon('chevronDown'));
    const body=element('div','','task-part-content');
    // Save legacy linked entries as checklist items when this part is edited.
    function changeRequirements(change,options){
      return update((entry,tasks)=>{
        if(legacy)return {...entry,checklist:change(taskChecklist(entry))};
        const current=taskParts(entry);
        if(!current.some(item=>item.id===part.id))return null;
        return {...entry,parts:current.map(item=>item.id===part.id
          ? {...item,checklist:change(taskPartRequirements(item,tasks)),taskIds:[]}
          : item)};
      },options);
    }
    const checklist=element('section','','task-part-checklist');
    const checkHeader=element('div','','task-part-heading');
    checkHeader.append(element('h4','Requirements'),ribbonTool('Add requirement','plus',async()=>{
      const title=await ask('Requirement');
      if(title)changeRequirements(items=>[...items,{id:crypto.randomUUID(),title,done:false}]);
    }));
    checklist.append(checkHeader);
    for(const item of taskPartRequirements(part,project.tasks)){
      const row=element('div','','task-part-check');
      const itemLabel=element('label');
      const toggle=element('input');
      toggle.type='checkbox';
      toggle.checked=Boolean(item.done);
      toggle.onchange=()=>{
        const done=toggle.checked;
        if(!changeRequirements(items=>items.map(step=>step.id===item.id?{...step,done}:step),{redraw:false}))toggle.checked=!done;
      };
      itemLabel.append(toggle,element('span',item.title));
      row.append(itemLabel,ribbonTool('Remove '+item.title,'close',()=>changeRequirements(items=>items.filter(step=>step.id!==item.id))));
      checklist.append(row);
    }
    body.append(checklist);
    group.append(label,body);
    right.append(group);
  }
  const legacy=taskChecklist(task);
  if(legacy.length)showPart({id:'legacy-checklist',title:'Requirements',checklist:legacy},0,true);
  parts.forEach((part,index)=>showPart(part,index+Number(legacy.length>0)));
  section.append(left,right);
  detail.append(header,section);
  return detail;
}

function renderAllTasks(host){
  const controls=element('div','','library-toolbar'),filter=element('select');
  filter.ariaLabel='Show tasks';
  for(const label of taskListViews)filter.add(new Option(label));
  const list=element('section');
  controls.classList.add('drive-task-controls','drive-controls');
  const search=element('input');search.type='search';search.placeholder='Search tasks';search.ariaLabel=search.placeholder;
  const searchRow=toolbarSearch(search);
  const accounts=mailToolbarMenu('Accounts','profile','start'),create=libraryPopup('New','plus');
  const accountsLabel=accounts.trigger.querySelector('span');
  create.trigger.append(element('span','New'),outlineIcon('next'));
  for(const popup of [accounts,create]){
    popup.trigger.classList.add('task-menu-trigger');
    popup.panel.classList.add('task-toolbar-menu');
  }
  create.trigger.classList.add('page-create');
  create.panel.classList.add('task-create-options');
  const pickTaskAccount=accountPicker(accounts.panel,()=>taskAccountScope,selection=>changeTaskNavigation(taskListScope,selection));
  for(const [id,label,domain] of [['','All tasks'],...taskAccounts]){
    const choice=pickTaskAccount(element('button',label),id?[id]:[]);
    choice.prepend(domain?taskAccountIcon(domain):outlineIcon('form'));
    accounts.panel.append(choice);
  }
  addSourceAction(accounts.panel,'Tasks');
  for(const [label,icon] of taskCreateChoices){
    const choice=button(label,()=>{
      create.panel.hidePopover();
      sourceTaskDialog(null,label==='Task'?undefined:label);
    });
    choice.prepend(outlineIcon(icon));create.panel.append(choice);
  }
  const [more,menu]=toolbarMore('More task actions',[]);
  const field=element('label','Show tasks','drive-view-field');field.append(filter);menu.append(field);menu.classList.add('drive-options-menu');
  const actions=element('div','','task-toolbar-actions');
  actions.append(create.trigger,pageSearchToggle(searchRow),more);
  controls.append(accounts.trigger,actions,accounts.panel,create.panel,menu);
  host.append(controls,searchRow,list);search.oninput=()=>draw();
  const dateFormat=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
  const today=new Date().toLocaleDateString('en-CA'),user=$('sidebar-profile-name').textContent.trim().toLowerCase();
  list.className='task-browser';
  const taskTrail=[];
  const expandedParts=new Map();
  function openTask(project,task){
    const selection={projectId:project.id,taskId:task.id};
    const existing=taskTrail.findIndex(item=>item.projectId===selection.projectId && item.taskId===selection.taskId);
    if(existing<0)taskTrail.push(selection);
    else taskTrail.length=existing+1;
    draw(true);
  }
  function draw(focus=false,returnId){
    const localToday=new Date().toDateString();
    const entries=files.filter(p=>!p.trash&&p.type==='Folder').flatMap(project=>(project.tasks||[]).map(task=>({project,task}))).filter(({project,task})=>{
      const query=search.value.trim().toLowerCase();
      if(taskAccountScope.size && !taskAccountScope.has(task.provider))return false;
      if(query && ![task.title,task.description,task.assignee,project.name].some(text=>text?.toLowerCase().includes(query)))return false;
      if(taskListScope==='Trash')return Boolean(task.trash);
      if(task.trash)return false;
      if(taskListScope==='Archive')return Boolean(task.archived);
      if(task.archived)return false;
      switch(taskListScope){
        case 'Pinned': return Boolean(task.pinned);
        case 'Starred': return Boolean(task.starred);
        case 'Queue': return task.bucket==='Queue' && task.status==='To do';
        case 'Backlog': return task.bucket==='Backlog' && task.status==='To do';
        case 'Active': return task.status==='In progress';
        case 'Completed': return task.status==='Done';
        case 'Tags': return Boolean(task.tags?.length);
        case 'Stream':
        case 'All': return true;
      }
      if(task.status==='Done')return false;
      if(taskListScope==='My tasks')return task.assignee?.toLowerCase()===user;
      if(taskListScope==='Today')return task.due===today;
      if(taskListScope==='Upcoming')return task.due>today;
      return true;
    });
    list.replaceChildren();
    const selected=taskTrail.at(-1);
    if(selected){
      const project=files.find(item=>item.id===selected.projectId && !item.trash);
      const task=project?.tasks?.find(item=>item.id===selected.taskId);
      if(task){
        const key=project.id+':'+task.id;
        if(!expandedParts.has(key))expandedParts.set(key,new Set([taskChecklist(task).length?'legacy-checklist':taskParts(task)[0]?.id]));
        const detail=taskDetailPage(project,task,{
          back:()=>{draw(true,taskTrail.pop().taskId);},
          refresh:()=>draw(),
          openParts:expandedParts.get(key)
        });
        list.append(detail);
        if(focus)detail.querySelector('h2').focus();
        return;
      }
      taskTrail.pop();draw(focus);return;
    }
    if(!entries.length){
      const titles={Today:'No tasks due today','My tasks':'No tasks assigned to you',Upcoming:'No upcoming tasks',Completed:'No completed tasks',Open:'No open tasks'};
      const noTasks=!files.some(file=>!file.trash && file.type==='Folder' && file.tasks?.length);
      const empty=noTasks && !search.value.trim() && !taskAccountScope.size && ['Stream','Open','All'].includes(taskListScope)
        ? emptyPanel('form','No tasks yet','Add a task to keep track of your work.')
        : driveEmptyState('form',search.value.trim()?'No matching tasks':titles[taskListScope] || 'No tasks yet');
      if(search.value.trim())empty.append(button('Clear search',()=>{search.value='';draw();search.focus()}));
      list.append(empty);return;
    }
    const feed=element('div','','task-feed');
    list.append(feed);
    for(const entry of entries){
      const {project,task}=entry;
      const row=element('div','','task-inline');
      row.dataset.taskId=task.id;
      const open=()=>openTask(project,task);
      const title=button('',open,'preview-task-row');
      row.addEventListener('click',event=>{
        if(!event.target.closest('button,a,[popover]'))open();
      });
      title.append(element('strong',task.title));
      title.title=task.title;
      const description=element('span',task.description || '—','task-row-description');
      if(task.description)description.title=task.description;
      const folderLink=button('',()=>navigate('Home',project.id),'task-row-project');
      folderLink.append(outlineIcon('folder'),element('span',project.name));
      const statusLabel=taskStatusLabel(task);
      const formattedDate=task.due ? calendarDate(task.due).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : '';
      const due=formattedDate?element('time',formattedDate,'task-row-due'):element('span','—','task-row-due');
      if(formattedDate){
        due.dateTime=task.due;
        due.dataset.status=statusLabel;
        due.title=statusLabel;
        due.ariaLabel='Due '+formattedDate+', '+statusLabel;
      }
      const name=task.assignee?.trim();
      const assignee=element('span',taskAssigneeInitials(name),'task-row-assignee');
      assignee.title=name || 'Unassigned';
      assignee.ariaLabel=name?'Assigned to '+name:'Unassigned';

      function updateTask(change,focusLabel){
        const current=files.find(file=>file.id===project.id && !file.trash);
        const stored=current?.tasks?.find(item=>item.id===task.id);
        if(!stored){draw();return;}
        const tasks=current.tasks.map(item=>item===stored?{...item,...change(stored)}:item);
        const changed=files.map(file=>file===current?{...file,tasks,updated:Date.now()}:file);
        if(!save(changed,{background:true,userInitiated:true}))return;
        draw();
        const updated=list.querySelector('[data-task-id="'+CSS.escape(task.id)+'"]');
        const control=Array.from(updated?.querySelectorAll('button') || []).find(button=>button.ariaLabel===focusLabel);
        const focusTarget=control && getComputedStyle(control).visibility==='visible'
          ? control : updated?.querySelector('.task-row-metadata>.toolbar-more');
        focusTarget?.focus({preventScroll:true});
      }
      const toggle=(property,label)=>updateTask(current=>({[property]:!current[property]}),label);
      const pin=ribbonTool('Pin task','pin',()=>toggle('pinned','Pin task'));
      const star=ribbonTool('Star task','star',()=>toggle('starred','Star task'));
      pin.setAttribute('aria-pressed',String(Boolean(task.pinned)));
      star.setAttribute('aria-pressed',String(Boolean(task.starred)));
      const existing=Array.isArray(task.tags)?task.tags:[];
      const dots=element('span','','task-row-tag-dots');
      dots.setAttribute('aria-hidden','true');
      for(const name of existing.slice(0,3).reverse())showMailTagColor(dots,name);
      const editTags=async()=>{
        const value=await workspacePrompt('Task tags, separated by commas',existing.join(', '));
        if(value===null)return;
        const labels=value.split(',').map(tag=>tag.trim()).filter(Boolean);
        updateTask(()=>({tags:[...new Set(labels)]}),'Edit task tags');
      };
      const tags=ribbonTool('Edit task tags',dots,editTags);
      if(existing.length){
        tags.dataset.hasTags='';
        tags.title='Tags: '+existing.join(', ');
      }
      const [options,popup]=toolbarMore('Task options',[
        ['Edit task',()=>projectTaskDialog(project,task)],
        [task.pinned?'Unpin task':'Pin task',()=>toggle('pinned','Task options')],
        [task.starred?'Unstar task':'Star task',()=>toggle('starred','Task options')],
        ['Edit task tags',editTags],
        [task.status==='Done'?'Reopen task':'Mark done',()=>updateTask(current=>({status:current.status==='Done'?'To do':'Done',workedAt:Date.now()}),'Task options')],
        [task.archived?'Restore from archive':'Archive task',()=>updateTask(current=>({archived:!current.archived}),'Task options')],
        [task.trash?'Restore from trash':'Move to trash',()=>updateTask(current=>({trash:!current.trash}),'Task options')]
      ]);
      if(task.source)popup.append(button('Open source',()=>{popup.hidePopover();visitTaskSource(task.source)}));
      const status=element('span','','task-row-status');
      status.dataset.status=statusLabel;
      status.title=statusLabel;
      status.append(outlineIcon(taskIcons[statusLabel]),element('span',statusLabel));
      const context=element('div','','task-row-context');
      context.append(folderLink,status);
      const workedDate=new Date(task.workedAt);
      const worked=Number.isFinite(task.workedAt) && task.workedAt>0 && Number.isFinite(workedDate.getTime())
        ? element('time',workedDate.toDateString()===localToday?agendaClock(workedDate):dateFormat.format(workedDate),'task-row-worked')
        : element('span','—','task-row-worked');
      if(worked.tagName==='TIME'){
        worked.dateTime=workedDate.toISOString();
        worked.title='Last worked on '+workedDate.toLocaleString();
        worked.ariaLabel=worked.title;
      }else worked.ariaLabel='No task activity recorded';
      const tools=element('div','','task-row-tools');
      tools.append(pin,star,tags);
      const metadata=element('div','','task-row-metadata');
      metadata.append(assignee,worked,options,popup);
      const rowActions=element('div','','task-row-actions');
      rowActions.append(tools,metadata);
      row.append(title,description,context,due,rowActions);
      feed.append(row);
    }
    if(focus){
      const previous=returnId && feed.querySelector('[data-task-id="'+CSS.escape(returnId)+'"] .preview-task-row');
      (previous || feed.querySelector('.preview-task-row'))?.focus();
    }
  }
  function updateTaskNavigation(){
    taskTrail.length=0;
    filter.value=taskListScope;
    accountsLabel.textContent=taskAccountScope.size ? 'Accounts ('+taskAccountScope.size+')' : 'Accounts';
    draw();
  }
  filter.onchange=()=>changeTaskNavigation(filter.value,taskAccountScope);
  controls.addEventListener('task-navigation',updateTaskNavigation);
  updateTaskNavigation();
}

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
    tasks.push({id:crypto.randomUUID(), title, status:projectStages[0], assignee:'', due:'', description:'', fileId:file.id});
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
        task.id===source.id?{...task,status:stage}:task)}:file));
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
function projectTaskDialog(project,task) {
  const dialog=$('file-action-dialog');
  $('file-action-title').textContent=task?'Edit task':'New task';
  const form=element('form'),title=field('Task name','input',task?.title || '',form);
  title.required=true;title.maxLength=300;
  const desc=field('Description','textarea',task?.description || '',form);
  const assignee=field('Assignee','input',task?.assignee || '',form);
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
      status.textContent='This task changed. Reopen the board to edit its latest version.';return;
    }
    const list=current.tasks || [];
    const tasks=task ? list.flatMap(t=>t.id===task.id?(change?[change]:[]):[t]) : [...list,change];
    if(save(files.map(f=>f.id===current.id?{...f,tasks,updated:Date.now()}:f))) dialog.close();
  }
  const actions=element('div','','actions');
  actions.append(element('button','Save task','primary'),button('Cancel',()=>dialog.close()));
  if(task?.source)actions.append(button('Open source',()=>visitTaskSource(task.source)));
  if(task) actions.append(button('Delete task',async()=>{if(await workspaceConfirm('Delete this task?', 'Delete task'))commit(null);}));
  form.append(status,actions);form.onsubmit=e=>{
    e.preventDefault();if(!title.value.trim())return title.focus();
    commit({...task,id:task?.id || crypto.randomUUID(),title:title.value.trim(),description:desc.value.trim(),assignee:assignee.value.trim(),due:due.value,status:stage.value,priority:priority.value,fileId:linked.value || null,checklist:checklist()});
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
            next[next.indexOf(project)]={...project,updated:Date.now(),tasks:[...(project.tasks || []),{...task,id:crypto.randomUUID()}]};
          }
        }
        if(!save(next))throw Error('Could not save the imported folders.');
      };
    });
}

function sourceTaskDialog(source) {
  const dialog=$('file-action-dialog');
  if(dialog.open)dialog.close();
  $('file-action-title').textContent=source?'Create linked task':'New task';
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
  const priority=taskPriorityField(form);
  if(source)form.append(element('p','Source · '+source.name));
  form.append(element('button','Create task','primary'));
  form.onsubmit=e=>{e.preventDefault();if(!title.value.trim())return;
    const p=project.value?files.find(f=>f.id===project.value&&!f.trash):create('Folder',newName.value.trim());if(!p||!p.name)return;
    const next={...p,updated:Date.now(),tasks:[...(p.tasks||[]),{id:crypto.randomUUID(),title:title.value.trim(),description:'',assignee:owner.value.trim(),due:due.value,priority:priority.value,status:'To do',source,fileId:source?.kind==='file'?source.id:null}]};
    if(save(project.value?files.map(f=>f.id===p.id?next:f):[...files,next])){dialog.close();navigate('Tasks')}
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
const taskListViews=['Open','My tasks','Today','Upcoming','Completed','All'];
function renderAllTasks(host){
  const controls=element('div','','library-toolbar'),filter=element('select');
  filter.ariaLabel='Show tasks';
  for(const label of taskListViews)filter.add(new Option(label));
  const list=element('section');
  controls.classList.add('drive-task-controls','drive-controls');
  const search=element('input');search.type='search';search.placeholder='Search tasks';search.ariaLabel=search.placeholder;
  const searchRow=toolbarSearch(search);
  const [more,menu]=toolbarMore('More task actions',[]);
  const field=element('label','Show tasks','drive-view-field');field.append(filter);menu.append(field);menu.classList.add('drive-options-menu');
  controls.append(pageSearchToggle(searchRow),pageCreate('New task','form',()=>sourceTaskDialog()),more,menu);
  host.append(controls,searchRow,list);search.oninput=draw;
  const today=new Date().toLocaleDateString('en-CA'),user=$('sidebar-profile-name').textContent.trim().toLowerCase();
  list.className='task-browser';
  let selectedId;
  function draw(){
    const entries=files.filter(p=>!p.trash&&p.type==='Folder').flatMap(project=>(project.tasks||[]).map(task=>({project,task}))).filter(({project,task})=>{
      const query=search.value.trim().toLowerCase();
      if(query && ![task.title,task.description,task.assignee,project.name].some(text=>text?.toLowerCase().includes(query)))return false;
      if(filter.value==='Completed')return task.status==='Done';
      if(filter.value!=='All'&&task.status==='Done')return false;
      if(filter.value==='My tasks')return task.assignee?.toLowerCase()===user;
      if(filter.value==='Today')return task.due===today;
      if(filter.value==='Upcoming')return task.due>today;
      return true;
    });
    list.replaceChildren();
    if(!entries.length){
      const noTasks=!files.some(file=>!file.trash && file.type==='Folder' && file.tasks?.length);
      const empty=noTasks && !search.value.trim() && ['Open','All'].includes(filter.value)
        ? emptyPanel('form','No tasks yet','Add a task to keep track of your work.')
        : driveEmptyState('form',search.value.trim()?'No matching tasks':filter.value==='Today'?'No tasks due today':filter.value==='My tasks'?'No tasks assigned to you':filter.value==='Upcoming'?'No upcoming tasks':filter.value==='Completed'?'No completed tasks':filter.value==='Open'?'No open tasks':'No tasks yet');
      if(search.value.trim())empty.append(button('Clear search',()=>{search.value='';draw();search.focus()}));
      list.append(empty);return;
    }
    const feed=element('div','','task-feed'),detail=element('section','','task-inspector');
    list.append(feed,detail);
    const buttons=new Map();
    function inspect({project,task}){
      selectedId=task.id;
      for(const [id,row] of buttons)row.setAttribute('aria-pressed',String(id===selectedId));
      const location=button(project.name,()=>navigate('Home',project.id),'drive-task-project');
      location.prepend(outlineIcon('folder'));
      detail.replaceChildren(location,element('h2',task.title));
      const fields=element('dl');
      for(const [label,value] of [['Status',task.status],['Priority',task.priority || 'No priority'],['Assignee',task.assignee||'Unassigned'],['Due date',task.due||'None']])fields.append(element('dt',label),element('dd',value));
      detail.append(fields);
      if(task.description)detail.append(element('p',task.description));
      if(taskChecklist(task).length){
        const items=element('section','','task-detail-checklist');
        items.append(element('h3','Checklist'));
        for(const step of taskChecklist(task)){
          const label=element('label'),toggle=element('input');toggle.type='checkbox';toggle.checked=Boolean(step.done);
          toggle.onchange=()=>{
            const current=files.find(f=>f.id===project.id&&!f.trash),entry=current?.tasks?.find(t=>t.id===task.id);
            if(!entry || !taskChecklist(entry).some(item=>item.id===step.id)){draw();return;}
            const updated={...entry,checklist:taskChecklist(entry).map(item=>item.id===step.id?{...item,done:toggle.checked}:item)};
            if(!save(files.map(f=>f.id===current.id?{...current,updated:Date.now(),tasks:current.tasks.map(t=>t.id===entry.id?updated:t)}:f)))toggle.checked=!toggle.checked;
          };
          label.append(toggle,element('span',step.title));items.append(label);
        }detail.append(items);
      }
      detail.append(button('Edit task',()=>projectTaskDialog(project,task)));
      if(task.source)detail.append(button('Open source',()=>visitTaskSource(task.source)));
    }
    for(const stage of new Set([...projectStages,...entries.map(e=>e.task.status)])){
      const group=entries.filter(e=>e.task.status===stage);
      if(!group.length)continue;
      feed.append(element('small',stage+' · '+group.length));
      for(const entry of group){
        const row=button('',()=>inspect(entry),'preview-task-row');
        const task=entry.task, taskRow=element('div','','task-inline');
        const check=element('input');check.type='checkbox';check.checked=task.status==='Done';
        check.ariaLabel=(check.checked?'Reopen ':'Complete ')+task.title;
        check.onchange=()=>{
          const current=files.find(file=>file.id===entry.project.id && !file.trash);
          const stored=current?.tasks?.find(item=>item.id===task.id);
          if(!stored || stored.status!==task.status){draw();return;}
          const tasks=current.tasks.map(item=>item.id===task.id?{...item,status:check.checked?'Done':'To do'}:item);
          const changed=files.map(file=>file===current?{...file,tasks,updated:Date.now()}:file);
          if(!save(changed,{background:true,userInitiated:true})){check.checked=task.status==='Done';return;}
          draw();
          (feed.isConnected ? feed : list).querySelector('input[type=checkbox]')?.focus({preventScroll:true});
        };
        const text=element('span','','task-name');text.append(element('strong',task.title),element('small',entry.project.name));
        const fields=element('span','','task-row-fields');
        const due=task.due ? calendarDate(task.due).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : '';
        for(const [label,value] of [['Priority',task.priority],['Assignee',task.assignee],['Due',due]])if(value) {
          const item=element('small',value);item.ariaLabel=label+' '+value;fields.append(item);
        }
        row.append(text,fields);
        buttons.set(task.id,row);taskRow.append(check,row);feed.append(taskRow);
      }
    }
    inspect(entries.find(e=>e.task.id===selectedId)||entries[0]);
  }
  filter.onchange=()=>{
    draw();
    window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Tasks'}));
  };
  draw()
}

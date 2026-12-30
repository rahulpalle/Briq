const scoutModelNames=new Map([
  ['gpt-6.2-sol','GPT-6.2 Sol'],
  ['claude-sonnet-5-5','Claude Sonnet 5.5'],
  ['gemini-3.8-flash','Gemini 3.8 Flash'],
  ['gpt-6-luna','GPT-6 Luna'],
  ['claude-opus-5-5','Claude Opus 5.5']
]);
const workspacePreferences={
  compact:['compact','false'], sidebarCollapsed:['settings-sidebar','false'], sidebarMotion:['settings-motion','system'],
  defaultFileView:['settings-view','auto'], assistantModel:['settings-model',':auto'],
  assistantContext:['settings-context','workspace'], assistantActions:['settings-actions','true'],
  assistantMemory:['settings-memory-enabled','false'], assistantEffort:[null,'1'],
  assistantEffortAuto:[null,'true']
};
const workspacePreference=name=>workspaceStorage.getItem('synchronous.'+name) ?? workspacePreferences[name][1];
const assistantActionsEnabled=()=>workspacePreference('assistantActions')!=='false';
const assistantMemoryKey='synchronous.assistantInstructions';
const workspaceTitleKey='synchronous.workspaceTitle';
const displayNameKey='synchronous.displayName';
const workspaceTitle=()=>workspaceStorage.getItem(workspaceTitleKey) || 'Workspace';
const savedAssistantInstructions=()=>workspacePreference('assistantMemory')==='true' ? workspaceStorage.getItem(assistantMemoryKey) || '' : '';
let modelRequest=0,connectionsRequest=0;
let localReasoningAvailable=false;
let reasoningLevelsByModel = {};
const assistantEffortLevels = [['low','Light'],['medium','Medium'],['high','High']];

function resolvedAssistantModel() {
  const select=$('settings-model');
  if(select.value && select.value!==':auto')return select.value;
  // Prefer the personal connection, then the first available model in the picker.
  const connected=[...select.options].filter(option=>!option.disabled && ![':auto','local'].includes(option.value));
  return (connected.find(option=>option.value.startsWith('personal:')) || connected[0])?.value || 'local';
}

// A busy model can cool down for a minute in this tab. Never switch vendors
// or mix a personal connection with workspace credentials.
const scoutBusyUntil=new Map();
function scoutRouteOptions(model,select,complex){
  const provider=id=>/^claude-/.test(id)?'anthropic':/^gemini-/.test(id)?'google':
    /^(?:gpt-|o[134](?:-|$))/.test(id)?'openai':null;
  const family=provider(model);
  if(!family || select.value!==':auto')return [model];
  const options=[...select.options].filter(o=>!o.disabled&&provider(o.value)===family).map(o=>o.value);
  const capacity=id=>/-(?:mini|nano|flash)(?:-|$)/.test(id)?0:
    /-(?:opus|pro)(?:-|$)/.test(id)||reasoningLevelsByModel[id]?.includes('xhigh')?2:1;
  const ready=options.filter(id=>!(scoutBusyUntil.get(id)>Date.now()));
  if(!ready.length)return [model];
  return complex?ready.sort((a,b)=>capacity(b)-capacity(a)):ready.sort((a,b)=>capacity(a)-capacity(b));
}

// Route by the work requested, including dictated numbers and corrections.
// Keep this pure so a call or a queued prompt cannot inherit the composer's files.
function scoutNeedsReasoning(prompt,count=0) {
  if(prompt.length>1800 || count>=3)return true;
  const quantitative=/\b(?:how (?:many|much|long|old|fast|far)|what (?:date|percent|fraction)|calculate|total|average|probability|ratio|perimeter|discount|remainder|velocity|distance|acceleration|increase|decrease|per (?:hour|second|minute))\b/i.test(prompt);
  if(quantitative && (prompt.match(/\d+(?:[.,]\d+)*|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|quarter|twice|dozen)\b/gi)||[]).length>=2)return true;
  return /\b(?:trace|predict|find|what|fix|test|optimi[sz]e|review|explain|rewrite|port|why)\b[\s\S]*\b(?:output|return value|exception|code|runtime|stack trace|unit tests?|race condition|python|javascript|typescript|sql|[a-z]+ function|regression|compile|returns?|prints?|throws?)\b/i.test(prompt) ||
    /(?:\x60{3}(?:js|py|ts|sql|java|rust|go|c\+\+)|(?:^|\n)\s*(?:def|function)\s+\w+\s*\()/i.test(prompt) ||
    /\b(?:evaluate|compare|contrast|analy[sz]e|explain|infer|weigh|identify)\b[\s\S]*\b(?:evidence|mechanisms?|causes?|consequences|trade[- ]?offs?|alternatives|hypothes[ie]s|scenarios|conflicting|uncertainty|risks?)\b/i.test(prompt) ||
    /\b(?:verify|test|check|validate)\b[\s\S]*\b(?:fix|repair|revise|correct|retry|rerun)\b|\b(?:fix|repair|revise|correct)\b[\s\S]*\b(?:verify|test|validate|rerun)\b/i.test(prompt) ||
    /\b(?:prove|derive|solve|refactor|implement|algorithm|complexity|differential equation|probability|physics|chemistry|historical|history of|explain why)\b/i.test(prompt) ||
    /\b(deep research|in depth|board (?:pack|meeting)|independent review|due diligence|thoroughly|comprehensive|multi-step|reconcile|audit|debug|root cause|sensitivity analysis|forecast scenarios|cross-check)\b/i.test(prompt) ||
    (prompt.match(/\b(?:compare|analy[sz]e|calculate|extract|draft|build|create|schedule|verify|summari[sz]e|update|review)\b/gi)||[]).length>=3;
}

function assistantRoute(prompt,{attachmentCount=assistantAttachments.size,prior}={}) {
  const select=$('settings-model');
  const continuation=prior && prompt.length<=320 &&
    /^(?:(?:please|actually|wait|okay|ok|so|no)[,. ]+)*(?:(?:do|run|try|calculate|use|check|revise|verify|recalculate|explain|compare|test) (?:it|this|that|those|them|the same|again|instead)|(?:and |now )?(?:what (?:if|about)|how about)|(?:now )?(?:redo|recalculate|recompute|recheck|rerun)|why (?:is that|did that)|same (?:thing|calculation)|(?:now |but )?(?:use|with|assuming|change)\b.*\binstead)\b/i.test(prompt);
  const complex=scoutNeedsReasoning(prompt,attachmentCount) || Boolean(continuation && scoutNeedsReasoning(prior));
  const [model,fallbackModel]=scoutRouteOptions(resolvedAssistantModel(),select,complex);
  const auto=select.value===':auto';
  const automatic=auto || workspacePreference('assistantEffortAuto')==='true';
  const id=model.replace(/^personal:/,'');
  const supported=Object.hasOwn(reasoningLevelsByModel,id)?reasoningLevelsByModel[id]:[];
  const levels=model==='local'?[]:assistantEffortLevels;
  // Auto sizes a turn locally, without a second model call or changing providers mid-task.
  const preferred=Number(workspacePreference('assistantEffort'));
  let index=Number.isInteger(preferred)?Math.max(0,Math.min(2,preferred)):1;
  if(automatic){
    if(complex)index=2;
    else if(!prompt.trim() || prompt.length>200 || attachmentCount || /\b(analy[sz]e|compare|research|plan|review|create|schedule|build|edit|convert|summari[sz]e)\b/i.test(prompt))index=1;
    else index=0;
  }
  index=Math.min(index,Math.max(0,levels.length-1));
  const reasoningEffort=levels[index]?.[0];
  return {model,fallbackModel,auto,automatic,levels,index,reasoningEffort,native:supported.includes(reasoningEffort)};
}

function renderAssistantModelControls() {
  const {auto,automatic,levels,index,native}=assistantRoute($('assistant-prompt').value);
  const choice=$('settings-model').selectedOptions[0];
  const name=auto?'Auto':choice?.text || 'Built-in';
  const label=levels[index]?.[1] || 'Auto';
  const slider=$('assistant-effort');
  const settings=$('settings-effort');
  const help=!levels.length?'Connect a model to adjust reasoning effort.':
    auto?'Auto selects the model and effort. Choose a model to adjust effort.':
    native?'Choose Light, Medium or High reasoning effort.':
    'Scout adjusts its instructions and response budget for this model.';
  settings.disabled=auto || !levels.length;
  settings.value=settings.disabled || automatic?'auto':String(index);
  settings.title=help;
  slider.parentElement.hidden=auto;
  slider.disabled=auto || levels.length<2;
  slider.max=String(levels.length>1?levels.length-1:2);
  slider.value=String(levels.length?index:1);
  slider.setAttribute('aria-valuetext',label);
  slider.parentElement.style.setProperty('--effort-progress',(Number(slider.value)/Number(slider.max)*100)+'%');
  slider.parentElement.title=help;
  $('assistant-effort-help').textContent=auto?'':help;
  $('assistant-model-name').textContent=name;
  $('assistant-effort-label').hidden=auto;
  $('assistant-effort-label').textContent=auto?'':label;
  $('assistant-model-label').textContent=auto?name:name+', '+label;
  $('assistant-model-trigger').title='Model options · '+name+(auto?'':' · '+label);
}

function showAssistantProviders(open){
  const panel=$('assistant-provider-menu'),choice=$('assistant-model-choice');
  panel.hidden=!open;
  choice.setAttribute('aria-expanded',String(open));
  if(open){
    const selected=panel.querySelector('[aria-pressed=true]') || panel.querySelector('button:enabled');
    selected?.focus({preventScroll:true});
    selected?.scrollIntoView({block:'nearest'});
  }
}

function initializeAssistantModelMenu(){
  const menu=$('assistant-model-menu'),choice=$('assistant-model-choice');
  const slider=$('assistant-effort');
  const row=choice.parentElement;
  row.prepend(outlineIcon('brain'));
  choice.append(outlineIcon('next'));
  choice.onclick=()=>showAssistantProviders($('assistant-provider-menu').hidden);
  menu.addEventListener('toggle',()=>{
    showAssistantProviders(false);
    if(menu.open)renderAssistantModelControls();
  });
  menu.addEventListener('keydown',event=>{
    const panel=$('assistant-provider-menu');
    if(panel.hidden)return;
    if(event.key==='Escape'){
      event.preventDefault();
      showAssistantProviders(false);
      choice.focus();
    }else if(panel.contains(event.target) && ['ArrowUp','ArrowDown','Home','End'].includes(event.key)){
      event.preventDefault();
      const rows=[...panel.querySelectorAll('button:enabled')];
      const index=rows.indexOf(document.activeElement);
      const next=event.key==='Home'?0:event.key==='End'?rows.length-1:(index+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
      rows[next]?.focus();
    }
  });
  slider.oninput=()=>{
    showAssistantProviders(false);
    const value=slider.value;
    setWorkspacePreference('assistantEffort',value);
    if(workspacePreference('assistantEffortAuto')==='true')setWorkspacePreference('assistantEffortAuto','false');
  };
}

function applyWorkspacePreference(name) {
  const value=workspacePreference(name);
  const control=$(workspacePreferences[name][0]);
  if(control?.type==='checkbox')control.checked=value==='true';
  else if(name==='assistantModel'){
    control.value=[...control.options].some(option=>!option.disabled && option.value===value)?value:':auto';
    $('assistant-model-options').replaceChildren(...[...control.options].filter(option=>option.value!=='local').map(option=>{
      const row=button(option.text,()=>{
        if(option.value!==':auto' && workspacePreference('assistantEffortAuto')==='true')setWorkspacePreference('assistantEffortAuto','false');
        setWorkspacePreference('assistantModel',option.value);
        showAssistantProviders(false);
        $('assistant-model-choice').focus();
      });
      row.disabled=option.disabled;
      if(option.disabled)row.title='Provider not connected for this model';
      row.setAttribute('aria-pressed',String(option.value===control.value));
      return row;
    }));
  }else if(control)control.value=value;
  switch(name){
    case 'compact':document.body.classList.toggle('compact',control.checked);break;
    case 'sidebarCollapsed':if(!narrowSidebar.matches && !activeEditor)restoreSidebar();break;
    case 'sidebarMotion':document.body.classList.toggle('without-sidebar-motion',value==='off');break;
    case 'defaultFileView':if(!activeEditor)render();break;
    case 'assistantContext':control.value=value==='selection'?value:assistantReadingMode();refreshAssistantContext();break;
    case 'assistantModel':renderAssistantModelControls();refreshAssistantContext();break;
    case 'assistantEffort':
    case 'assistantEffortAuto':renderAssistantModelControls();break;
    case 'assistantActions':refreshAssistantContext();break;
  }
}
function setWorkspacePreference(name,value) {
  try {
    workspaceStorage.setItem('synchronous.'+name,value);
    if(name==='assistantContext'){assistantAgentRuns.delete(assistantThreadId);assistantFolderReads.clear();}
    applyWorkspacePreference(name);
    $('settings-status').textContent='';
  }
  catch(error){applyWorkspacePreference(name);$('settings-status').textContent=error.message;}
}
function setPersonalModelOption(model){
  const select=$('settings-model');
  for(const option of [...select.options])if(option.value.startsWith('personal:'))option.remove();
  if(model)select.add(new Option(model+' · Personal','personal:'+model));
  $('settings-model-disconnect').hidden=!model;
}
let pendingAssistantModels;
function loadAssistantModels() {
  pendingAssistantModels ||= refreshAssistantModels().finally(()=>{pendingAssistantModels=undefined;});
  return pendingAssistantModels;
}
async function refreshAssistantModels() {
  const request=++modelRequest;
  const status=$('settings-model-state'),refresh=$('settings-model-refresh');
  if(!workspaceHasServer && !workspaceStaticPreview){status.textContent='Built-in actions are available.';refresh.hidden=true;$('settings-personal-model').hidden=true;return;}
  if(workspaceStaticPreview)$('settings-personal-model').hidden=true;
  refresh.disabled=true;
  try{
    const response=await fetch(scoutEndpoint('models'),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Could not load models from the workspace server.');
    const {models,personalModel,personalStorage,reasoningLevels,localReasoning}=await response.json();if(request!==modelRequest)return;
    localReasoningAvailable=!workspaceStaticPreview && localReasoning===true;
    reasoningLevelsByModel=reasoningLevels || {};
    const select=$('settings-model');
    select.replaceChildren(new Option('Auto',':auto'),new Option(localReasoningAvailable?'Built-in + local reasoning':'Built-in','local'));
    for(const id of new Set([...scoutModelNames.keys(),...(models || [])])){
      const option=new Option(scoutModelNames.get(id) || id,id);
      option.disabled=!models?.includes(id);
      select.add(option);
    }
    setPersonalModelOption(personalModel);
    applyWorkspacePreference('assistantModel');
    $('settings-key-storage').textContent=personalStorage==='account'?'Your API key is encrypted in your account.':'The server keeps this connection in memory for up to 12 hours.';
    if(!$('settings-model-id').value || personalModel)$('settings-model-id').value=personalModel || '';
    status.textContent=(models?.length || personalModel)?'Connected models receive your message, conversation history, and selected context.':
      localReasoningAvailable?'Built-in actions are ready. Local reasoning can use up to three recent local exchanges in this chat.':
      'Built-in actions are ready. Connect a model for open-ended requests.';
  }catch(error){
    if(request===modelRequest){
      localReasoningAvailable=false;
      status.textContent='Could not refresh connected models. Built-in actions are available.';
    }
  }
  finally{if(request===modelRequest)refresh.disabled=false;}
}

const settingsProviders=[
  ['drive','Google Drive','accounts/drive'],['onedrive','OneDrive','accounts/onedrive'],
  ['gmail','Gmail','accounts/gmail'],['outlook','Outlook Mail','accounts/outlook'],
  ['google','Google Calendar','calendars/google'],['microsoft','Outlook Calendar','calendars/microsoft'],
  ['onenote','OneNote','onenote'],['notion','Notion','notion']
];
async function loadSettingsConnections() {
  const target=$('settings-providers'),refresh=$('settings-connections-refresh');
  const generation=++connectionsRequest;
  if(!workspaceHasProviderAPI){target.textContent='Account connections require a workspace server.';refresh.hidden=true;return;}
  target.textContent='Checking connections…';refresh.disabled=true;
  try{
    const response=await fetch('/api/accounts/status',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Could not load account connections.');
    const states=await response.json();if(generation!==connectionsRequest)return;
    target.replaceChildren();
    for(const [key,name,path] of settingsProviders){
      const state=states[key];
      const boxes=key==='gmail' && state?.connected && Array.isArray(state.mailboxes) && state.mailboxes.length ? state.mailboxes : state?.connected ? [{email:state.email,connectionId:state.connectionId}] : [];
      const connect=()=>{
        const start=()=>assignWorkspaceLocation('/api/'+path+'/connect?return=settings');
        if(closeEditor(start))start();
      };
      if(!boxes.length){
        const row=element('div','','settings-provider'),label=element('div');
        const status=element('small',!state?'Unavailable':state.configured?'Ready to connect':'Server setup required');
        label.append(element('span',name),status);row.append(label);target.append(row);
        if(!state?.configured)continue;
        const action=button('Connect',()=>connect());
        action.setAttribute('aria-label','Connect '+name);row.append(action);
        continue;
      }
      for(const box of boxes){
        const row=element('div','','settings-provider'),label=element('div');
        const status=element('small',box.email || 'Connected');
        label.append(element('span',name),status);row.append(label);
        const action=button('Disconnect',async()=>{
          action.disabled=true;
          try{
            const suffix=box.connectionId ? '?connection='+encodeURIComponent(box.connectionId) : '';
            const r=await fetch('/api/'+path+'/disconnect'+suffix,{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Calendar':'1'},body:'{}'});
            if(!r.ok)throw Error('Could not disconnect '+name+'.');
            await loadSettingsConnections();if(!activeEditor)render();
          }catch(error){status.textContent=error.message;action.disabled=false;}
        });
        action.setAttribute('aria-label','Disconnect '+(box.email || name));row.append(action);target.append(row);
      }
      if(key==='gmail' && state.configured){
        const row=element('div','','settings-provider');
        const action=button('Connect another Google account',()=>connect());
        row.append(action);target.append(row);
      }
    }
  }catch(error){if(generation===connectionsRequest)target.textContent=error.message;}
  finally{if(generation===connectionsRequest)refresh.disabled=false;}
}

function openWorkspaceSettings(section='profile'){
  const dialog=$('settings-dialog'),tab=$('settings-tab-'+section);
  $('settings-sidebar').value=workspacePreference('sidebarCollapsed');
  if($('settings-theme'))$('settings-theme').value=window.synchronousTheme?.preference || 'dark';
  $('settings-memory-text').value=workspaceStorage.getItem(assistantMemoryKey) || '';
  $('settings-workspace-name').value=workspaceTitle();
  $('settings-workspace-status').textContent='';
  $('settings-display-name').value=workspaceStorage.getItem(displayNameKey) || '';
  $('settings-profile-status').textContent='';
  $('settings-sign-out-status').textContent='';
  $('settings-status').textContent='';
  briqPreferences.open(dialog);
  tab.click();
  tab.focus({preventScroll:true});
}

const settingsNumbers = new Intl.NumberFormat();
function writeSettingsMetrics(id, pairs) {
  $(id).replaceChildren(...pairs.map(([label,value])=>{
    const metric = element('div');
    metric.append(element('dt',label),element('dd',typeof value==='number'?settingsNumbers.format(value):value));
    return metric;
  }));
}

function renderSettingsMetrics() {
  const active = files.filter(file=>!file.trash);
  const chats = active.filter(file=>file.assistantChat);
  const library = active.filter(file=>!file.assistantChat && !isContainer(file));
  writeSettingsMetrics('settings-overview',[['Folders',active.filter(file=>file.type==='Folder').length],['Files',library.length],['Scout chats',chats.length]]);
  writeSettingsMetrics('settings-storage-metrics',[
    ['Files',library.length],['Items in Trash',files.filter(file=>file.trash).length],
    ['File versions and archives',new Set(files.flatMap(officeBlobKeys)).size]
  ]);
}

function weeklyAllowanceLabel(summary){
  if(!Number.isFinite(summary?.weeklyRemainingFraction))return 'Unavailable';
  const left=Math.max(0,Math.min(1,summary.weeklyRemainingFraction));
  return new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:1}).format(left)+' left';
}
async function workspaceUsageSummary(days){
  const response=await fetch(scoutEndpoint('usage','days='+days),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Could not load AI usage.');
  const summary=await response.json();
  if(!Array.isArray(summary.rows))throw Error('Usage figures are unavailable.');
  return summary;
}

let usageRequest=0;
async function loadSettingsUsage() {
  const request=++usageRequest;
  const status=$('settings-usage-status'), exportButton=$('settings-usage-export'), table=$('settings-usage-models');
  const daily=$('settings-usage-days');
  exportButton.hidden=table.hidden=daily.hidden=true;
  $('settings-usage-metrics').replaceChildren();
  if (!workspaceHasServer && !workspaceStaticPreview) {status.textContent='AI usage requires a workspace server.';return;}
  status.textContent='Loading AI usage…';
  const days=$('settings-usage-range').value;
  try {
    const summary=await workspaceUsageSummary(days);
    const {rows,scope}=summary;
    if(request!==usageRequest)return;
    const fields=['requests','measured','input','output','cached','reasoning'];
    const totals=Object.fromEntries(fields.map(field=>[field,0])), models=new Map(), dates=new Map();
    const breakdownFields=['requests','input','output'];
    for(const row of rows){
      for(const field of fields)totals[field]+=row[field];
      for(const [group,key] of [[models,scoutModelNames.get(row.model) || row.model],[dates,row.day]]){
        const entry=group.get(key) || {requests:0,input:0,output:0};
        for(const field of breakdownFields)entry[field]+=row[field];
        group.set(key,entry);
      }
    }
    writeSettingsMetrics('settings-usage-metrics',[
      ['Model requests',totals.requests],['Input tokens',totals.input],['Output tokens',totals.output],
      ['Cached input tokens',totals.cached],['Reasoning tokens',totals.reasoning],
      ['Weekly limit',weeklyAllowanceLabel(summary)],
      ...(Number.isFinite(summary.credits)?[['Credits',summary.credits+' credit'+(summary.credits===1?'':'s')]]:[])
    ]);
    const missing=totals.requests-totals.measured;
    const note=scope==='account'?'Completed provider responses for this account.':'Completed provider responses since the local server started.';
    status.textContent=(!totals.requests?'No AI usage recorded in this period. ':note+' ')+
      (missing ? settingsNumbers.format(missing)+' responses had no token counts. ' : '')+
      'Cached and reasoning tokens are included in the input and output totals.';
    const usageRow=([name,entry])=>{
      const row=element('tr');
      row.append(element('td',name),...breakdownFields.map(key=>element('td',settingsNumbers.format(entry[key]))));
      return row;
    };
    $('settings-usage-rows').replaceChildren(...[...models].sort(([,a],[,b])=>b.requests-a.requests).map(usageRow));
    $('settings-usage-day-rows').replaceChildren(...[...dates].sort(([a],[b])=>b.localeCompare(a)).map(usageRow));
    table.hidden=daily.hidden=exportButton.hidden=!rows.length;
    exportButton.onclick=()=>{
      const escape=value=>'"'+String(value).replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
      const columns=['day','model',...fields];
      const data=[columns.join(','),...rows.map(row=>columns.map(key=>escape(row[key])).join(','))].join('\r\n');
      downloadFile('ai-usage-'+days+'-days.csv','text/csv',data);
    };
  }catch(error){if(request===usageRequest)status.textContent=error.message;}
}

function renderSettingsPlugins() {
  const list = $('settings-added-plugins');
  const added = pluginApps.filter(app=>addedPlugins.has(app.name));
  list.replaceChildren(...added.map(app=>{
    const row = element('div','','settings-provider settings-plugin');
    const remove = button('Remove',()=>{
      setPluginAdded(app,false);
      renderSettingsPlugins();
      (list.querySelector('button') || $('settings-browse-plugins')).focus();
    });
    remove.setAttribute('aria-label','Remove '+app.name);
    row.append(pluginIcon(app),pluginIdentity(app),remove);
    return row;
  }));
  if (!added.length) list.append(element('p','No plugins added yet.','settings-hint'));
}

async function workspaceStorageSummary(details=false){
  if(window.betaAccount){
    if(details)await betaFlush();
    const response=await betaRequest('/beta/storage'+(details?'?details=1':''),{signal:AbortSignal.timeout(10000)});
    return response.json();
  }
  const estimate=await navigator.storage?.estimate?.().catch(()=>null);
  if(!Number.isFinite(estimate?.usage)||!(estimate.quota>0)){
    const saved=await localFileStorage();
    return {used:saved.used,quota:null,revisions:saved.revisions};
  }
  const revisions=details?(await localFileStorage()).revisions:undefined;
  return {used:estimate.usage,quota:estimate.quota,revisions};
}

let storageRequest=0;
async function loadSettingsStorage() {
  const request=++storageRequest;
  const status = $('settings-storage-quota');
  const meter=$('settings-storage-meter'), table=$('settings-storage-files');
  const percent=$('settings-storage-percent'),scope=$('settings-storage-scope');
  const refresh=$('settings-storage-refresh');
  meter.hidden=table.hidden=true;
  const hosted=Boolean(window.betaAccount);
  $('settings-storage-title').textContent=hosted?'Cloud storage':'Browser storage';
  scope.textContent=hosted?'Includes saved versions and files in Trash.':'Includes files and cached editor resources for this site on this device.';
  percent.textContent='';
  refresh.hidden=false;
  refresh.disabled=true;
  status.textContent='Checking storage…';
  try {
    const {used,quota,revisions}=await workspaceStorageSummary(true);
    if(request!==storageRequest)return;
    const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
    const display=bytes=>{
      const units=['B','KB','MB','GB','TB'];
      let unit=0;
      while(bytes>=1000 && unit<units.length-1){bytes/=1000;unit++;}
      return format.format(bytes)+' '+units[unit];
    };
    status.textContent=display(used)+' used';
    if(quota>0){
      const tenths=Math.floor(used/quota*1000);
      percent.textContent=used>0 && tenths===0?'<0.1%':format.format(tenths/10)+'%';
      status.textContent=display(used)+' of '+display(quota)+' used';
      meter.max=quota;
      meter.value=used;
      meter.classList.toggle('has-usage',used>0);
      meter.setAttribute('aria-valuetext',status.textContent);
      meter.hidden=false;
    }else if(!hosted){
      scope.textContent='Saved workspace files on this device. This browser does not report its storage limit.';
    }
    const sizes=new Map((revisions || []).map(({key,bytes})=>[key,bytes]));
    const largest=files.map(file=>({file,bytes:[...new Set(officeBlobKeys(file))].reduce((sum,key)=>sum+(sizes.get(key)||0),0)}))
      .filter(item=>item.bytes>0).sort((a,b)=>b.bytes-a.bytes || a.file.name.localeCompare(b.file.name)).slice(0,10);
    $('settings-storage-rows').replaceChildren(...largest.map(({file,bytes})=>{
      const row=element('tr'),name=element('td');
      name.append(button(file.name+(file.trash?' · Trash':''),()=>{
        $('settings-dialog').close();
        if(file.trash)navigate('Trash');else openWorkspaceFile(file);
      },'settings-text-button'));
      row.append(name,element('td',display(bytes)));
      return row;
    }));
    table.hidden=!largest.length;
  } catch {
    if(request===storageRequest)status.textContent='Storage usage is unavailable. Use Refresh storage to try again.';
  } finally {
    if(request===storageRequest)refresh.disabled=false;
  }
}

const briqPlans={
  individual:[
    {name:'Free',rate:0,description:'A personal workspace for everyday work.',
      features:['Docs, sheets, and slides','Tasks, notes, and calendar','Live meetings','Starter Scout allowance']},
    {name:'Pro',rate:20,description:'For professionals who work in Briq every day.',
      features:['Everything in Free','Higher Scout allowance','Connected email and calendars','Meeting recordings and transcripts','More file storage']},
    {name:'Max',rate:100,description:'For people who run more of their work through Scout.',
      features:['Everything in Pro','Highest individual Scout allowance','More space for recordings and files']}
  ],
  enterprise:[
    {name:'Free',rate:0,description:'A shared workspace for teams getting started.',
      features:['Shared team workspace','Docs, sheets, and slides','Team tasks and live meetings','Starter Scout allowance']},
    {name:'Pro',rate:25,description:'For teams that need shared capacity and admin controls.',
      features:['Everything in Teams Free','Workspace member management','Higher Scout allowance per seat','Meeting recordings and transcripts','Centralized seat billing']},
    {name:'Max',rate:125,description:'For organizations with heavier Scout and recording usage.',
      features:['Everything in Teams Pro','Highest Scout allowance per seat','More space for recordings and files']}
  ]
};
const annualPlanDiscount=.2;
const planCurrency=new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',maximumFractionDigits:2,minimumFractionDigits:0});
const annualPlanSelections=new Set();
let planAudience='individual',currentBriqPlan=null;

function renderBillingPlans(){
  const cards=$('billing-plan-cards'),portal=$('settings-billing-portal');
  const perSeat=planAudience==='enterprise';
  const canManage=!portal.hidden;
  const audienceLabel=perSeat?'Teams':'Individual';
  const plans=briqPlans[planAudience];
  const currentPlan=currentBriqPlan?.audience===planAudience
    ? plans.find(plan=>plan.name===currentBriqPlan.name)
    : undefined;
  $('billing-plan-availability').textContent=canManage?'Manage your subscription through the billing portal.':
    'Paid plan changes aren’t available in this workspace yet.';
  function showAnnualNote(){
    $('billing-annual-preview').hidden=!plans.some(plan=>plan.rate &&
      annualPlanSelections.has(planAudience+':'+plan.name));
  }
  cards.replaceChildren(...plans.map(plan=>{
    const key=planAudience+':'+plan.name;
    const current=plan===currentPlan;
    const upgrade=plan.rate>(currentPlan?.rate??0);
    const article=element('article','','billing-plan-card');
    article.setAttribute('aria-label',audienceLabel+' '+plan.name);
    const head=element('div','','billing-plan-card-heading');
    const option=element('label','','billing-plan-annual');
    const annual=element('input');
    annual.type='checkbox';annual.role='switch';annual.checked=annualPlanSelections.has(key);
    annual.setAttribute('aria-label','Annual billing for '+audienceLabel+' '+plan.name);
    option.append(annual,element('span','','billing-plan-switch'),'Annual');
    head.append(element('h5',plan.name),option);
    const priceRow=element('div','','billing-plan-price');
    const amount=element('strong'),period=element('span',perSeat?'/ seat / month':'/ month');
    const savings=element('span','','billing-plan-savings');
    const yearly=element('small','','billing-plan-yearly');
    priceRow.append(amount,period,savings);
    function updatePrice(){
      const annualPaid=annual.checked && plan.rate>0;
      const regularYear=plan.rate*12;
      const annualTotal=Math.round(regularYear*(1-annualPlanDiscount)*100)/100;
      amount.textContent=planCurrency.format(annualPaid?annualTotal/12:plan.rate);
      savings.hidden=yearly.hidden=!annualPaid;
      savings.textContent=annualPaid?'Save '+planCurrency.format(regularYear-annualTotal)+(perSeat?' per seat':''):'';
      yearly.textContent=annualPaid?planCurrency.format(annualTotal)+(perSeat?' per seat':'')+' billed yearly':'';
    }
    annual.onchange=()=>{
      if(annual.checked)annualPlanSelections.add(key);
      else annualPlanSelections.delete(key);
      updatePrice();showAnnualNote();
    };
    updatePrice();
    const features=element('ul');
    for(const feature of plan.features)features.append(element('li',feature));
    const label=current?'Current':upgrade?'Upgrade':canManage?'Manage in billing portal':'Choose '+plan.name;
    const select=button(label,()=>portal.click());
    if(current){
      select.classList.add('billing-plan-current');
      select.setAttribute('aria-current','true');
    }else if(upgrade){
      select.classList.add('billing-plan-upgrade');
    }
    select.disabled=current || !canManage;
    const actions=element('div','','billing-plan-card-actions');
    actions.append(select);
    article.append(head,element('p',plan.description),priceRow,yearly,features,actions);
    return article;
  }));
  showAnnualNote();
}

function initializeBillingPlans(){
  const trigger=$('billing-view-plans'),picker=$('billing-plans'),home=$('billing-home');
  const back=$('billing-plans-back'),scrollHost=picker.closest('.settings-panels');
  let overviewScroll=0;
  function reset(){
    picker.hidden=true;
    home.hidden=false;
  }
  back.append(outlineIcon('back'));
  trigger.onclick=()=>{
    overviewScroll=scrollHost.scrollTop;
    renderBillingPlans();
    home.hidden=true;
    picker.hidden=false;
    scrollHost.scrollTop=0;
    $('billing-plans-title').focus({preventScroll:true});
  };
  back.onclick=()=>{
    reset();
    scrollHost.scrollTop=overviewScroll;
    trigger.focus({preventScroll:true});
  };
  $('settings-dialog').addEventListener('close',reset);
  for(const option of picker.querySelectorAll('[data-plan-audience]'))option.onclick=()=>{
    planAudience=option.dataset.planAudience;
    for(const peer of picker.querySelectorAll('[data-plan-audience]'))peer.setAttribute('aria-pressed',String(peer===option));
    renderBillingPlans();
  };
  return {reset};
}

async function loadSettingsBilling() {
  const status=$('settings-billing-status'),portal=$('settings-billing-portal'),plan=$('settings-billing-plan');
  portal.hidden=plan.hidden=true;
  const viewPlans=$('billing-view-plans'),picker=$('billing-plans');
  viewPlans.hidden=!(window.briqIdentity?.id || window.betaAccount);
  currentBriqPlan=null;
  if(!picker.hidden)renderBillingPlans();
  if(window.briqIdentity?.id){
    status.textContent='Loading your plan…';
    try{
      const response=await fetch('/api/collab?space=files&action=billing',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(response.status===401){status.textContent='Your Briq session expired. Sign in again to view your plan.';return;}
      if(!response.ok)throw Error('Could not load your Briq plan. Reopen Billing to try again.');
      const {plan:name,monthlyPrice,currency,audience}=await response.json();
      if(typeof name!=='string' || !Number.isFinite(monthlyPrice))throw Error('Your plan details are unavailable.');
      $('settings-billing-plan-name').textContent=name;
      const price=new Intl.NumberFormat(undefined,{style:'currency',currency,maximumFractionDigits:2,minimumFractionDigits:0});
      $('settings-billing-plan-price').textContent=price.format(monthlyPrice)+' / month';
      status.textContent=name==='Free'?'There are no Briq subscription invoices on the Free plan.':'';
      plan.hidden=false;
      currentBriqPlan={name,audience:audience==='enterprise'?'enterprise':'individual'};
      if(!picker.hidden)renderBillingPlans();
    }catch(error){status.textContent=error.message;}
    return;
  }
  if(!window.betaAccount){
    status.textContent='Sign in to Briq to view your plan and invoices.';
    return;
  }
  status.textContent='Checking billing access…';
  try{
    const {configured}=await (await betaRequest('/beta/billing',{signal:AbortSignal.timeout(10000)})).json();
    portal.hidden=!configured;
    if(!picker.hidden)renderBillingPlans();
    status.textContent=configured ? 'Manage your subscription, payment methods, and invoices in the billing portal.' :
      'Billing access has not been enabled for this account.';
  }catch(error){status.textContent=error.message;}
}

async function loadSettingsSessions() {
  const refresh=$('settings-refresh-sessions');
  if(!window.betaAccount || refresh.disabled)return;
  const status=$('settings-session-count'), revoke=$('settings-revoke-sessions');
  $('settings-sessions').hidden=false;
  refresh.disabled=revoke.disabled=true;
  status.textContent='Checking active sessions…';
  try {
    const {otherSessions}=await (await betaRequest('/beta/account/sessions',{signal:AbortSignal.timeout(10000)})).json();
    status.textContent=otherSessions===0?'No other active sessions.':settingsNumbers.format(otherSessions)+' other active '+(otherSessions===1?'session.':'sessions.');
    revoke.disabled=!otherSessions;
  } catch(error){status.textContent=error.message;}
  finally{refresh.disabled=false;}
}

function showSettingsSms({configured,number,enabled}) {
  const status=$('settings-sms-status'),controls=$('settings-sms-controls');
  $('settings-sms-start').hidden=!configured;
  controls.hidden=!number;
  $('settings-sms-enabled').checked=enabled;
  $('settings-sms-enabled').disabled=!configured;
  status.textContent=number ? 'Verified number: '+number+(configured?'':'. SMS delivery is unavailable.') :
    configured ? 'Verify a mobile number to receive optional security alerts.' :
      'SMS delivery has not been enabled for this workspace.';
}

async function loadSettingsSms() {
  const status=$('settings-sms-status');
  if(!window.betaAccount){status.textContent='Sign in to a hosted workspace to set up SMS security alerts.';return;}
  try{showSettingsSms(await (await betaRequest('/beta/sms',{signal:AbortSignal.timeout(10000)})).json());}
  catch(error){status.textContent=error.message;}
}

function initializeSettingsSms(dialog){
  const start=$('settings-sms-start'),verify=$('settings-sms-verify'),enabled=$('settings-sms-enabled'),status=$('settings-sms-status');
  async function change(control,path,method,data){
    control.disabled=true;
    try{return await (await betaRequest('/beta/sms'+path,{method,headers:{'Content-Type':'application/json'},
      body:JSON.stringify(data),signal:AbortSignal.timeout(10000)})).json();}
    catch(error){status.textContent=error.message;}
    finally{control.disabled=false;}
  }
  start.onsubmit=async event=>{
    event.preventDefault();
    const phone=start.elements.phone.value.replace(/[\s()-]/g,'');
    const result=await change(event.submitter,'/start','POST',{phone,consent:start.elements.consent.checked});
    if(result){
      verify.hidden=false;
      status.textContent='Enter the verification code sent to your phone.';
      verify.elements.code.focus();
    }
  };
  verify.onsubmit=async event=>{
    event.preventDefault();
    const result=await change(event.submitter,'/verify','POST',{code:verify.elements.code.value});
    if(result){verify.reset();verify.hidden=true;start.reset();showSettingsSms(result);enabled.focus();}
  };
  enabled.onchange=async()=>{
    const desired=enabled.checked;
    const result=await change(enabled,'','PATCH',{enabled:desired});
    if(result)showSettingsSms(result);else enabled.checked=!desired;
  };
  $('settings-sms-remove').onclick=async event=>{
    const control=event.currentTarget;
    if(!await workspaceConfirm('Remove this verified mobile number?','Remove number'))return;
    const result=await change(control,'','DELETE',{});
    if(result){start.reset();verify.reset();verify.hidden=true;showSettingsSms(result);start.elements.phone.focus();}
  };
  dialog.addEventListener('close',()=>{start.reset();verify.reset();verify.hidden=true;});
}

function initializeWorkspaceSettings(){
  const dialog=$('settings-dialog');
  initializeSettingsSms(dialog);
  briqPreferences.setup(dialog);
  const tabs=[...dialog.querySelectorAll('.settings-tabs [role=tab]')];
  const billingCharts=initializeBillingCharts();
  const billingPlans=initializeBillingPlans();
  const symbols = {general:'home',account:'user',billing:'project',usage:'activity',storage:'storage',preferences:'settings',assistant:'scout',plugins:'plug',connections:'link',memory:'note',sms:'message'};
  for(const tab of tabs)tab.prepend(outlineIcon(tab.dataset.icon || symbols[tab.id.replace('settings-tab-','')]));
  function selectTab(tab){
    for(const item of tabs){
      const selected=item===tab;
      item.setAttribute('aria-selected',String(selected));item.tabIndex=selected?0:-1;
      $(item.getAttribute('aria-controls')).hidden=!selected;
    }
    dialog.querySelector('.settings-panels').scrollTop=0;
    briqPreferences.select(tab);
    if(dialog.open)window.recordSettingsPage?.(tab.id.slice('settings-tab-'.length));
    if (tab.id==='settings-tab-general' || tab.id==='settings-tab-storage')renderSettingsMetrics();
    if(tab.id==='settings-tab-security')loadSettingsSessions();
    if(tab.id==='settings-tab-billing'){
      loadSettingsBilling();
      billingCharts.load();
    }else{
      billingCharts.reset();
      billingPlans.reset();
    }
    if(tab.id==='settings-tab-usage')loadSettingsUsage();
    if(tab.id==='settings-tab-connections')loadSettingsConnections();
    if(tab.id==='settings-tab-plugins')renderSettingsPlugins();
    if(tab.id==='settings-tab-storage')loadSettingsStorage();
    if(tab.id==='settings-tab-sms')loadSettingsSms();
    tab.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  for (const link of dialog.querySelectorAll('[data-settings-section]')) link.onclick=()=>{
    const tab = $('settings-tab-'+link.dataset.settingsSection);
    selectTab(tab);
    tab.focus();
  };
  $('settings-browse-plugins').onclick=()=>{dialog.close();navigate('Plugins');};
  $('settings-open-trash').onclick=()=>{dialog.close();navigate('Trash');};
  $('settings-usage-range').onchange=loadSettingsUsage;
  $('settings-refresh-sessions').onclick=loadSettingsSessions;
  $('settings-storage-refresh').onclick=()=>{renderSettingsMetrics();loadSettingsStorage();};
  $('settings-timezone').textContent=Intl.DateTimeFormat().resolvedOptions().timeZone || 'Device default';
  $('settings-workspace-form').onsubmit=event=>{
    event.preventDefault();
    const name=$('settings-workspace-name').value.trim(),status=$('settings-workspace-status');
    if(!name){status.textContent='Enter a workspace name.';return;}
    try{workspaceStorage.setItem(workspaceTitleKey,name);status.textContent='Workspace name saved.';}
    catch(error){status.textContent=error.message;}
  };
  $('settings-billing-portal').onclick=()=>{
    const portal=$('settings-billing-portal'),status=$('settings-billing-status');
    async function open(){
      portal.disabled=true;
      try{
        await betaFlush();
        const {url}=await (await betaRequest('/beta/billing',{method:'POST',signal:AbortSignal.timeout(12000)})).json();
        assignWorkspaceLocation(url);
      }catch(error){status.textContent=error.message;}
      finally{portal.disabled=false;}
    }
    if(closeEditor(open))open();
  };
  $('settings-revoke-sessions').onclick=async()=>{
    if(!await workspaceConfirm('Sign out all other sessions?','Sign out'))return;
    async function revoke(){
      const control=$('settings-revoke-sessions'),status=$('settings-session-count'),refresh=$('settings-refresh-sessions');
      control.disabled=refresh.disabled=true;
      try {
        await betaRequest('/beta/account/sessions',{method:'DELETE',signal:AbortSignal.timeout(10000)});
        status.textContent='Other sessions signed out.';
      }catch(error){status.textContent=error.message;control.disabled=false;}
      finally{refresh.disabled=false;}
    }
    if(closeEditor(revoke))revoke();
  };
  for(const [i,tab] of tabs.entries()){
    tab.onclick=()=>selectTab(tab);
    tab.onkeydown=event=>{
      const next={ArrowRight:(i+1)%tabs.length,ArrowDown:(i+1)%tabs.length,
        ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowUp:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
      if(next===undefined)return;
      event.preventDefault();selectTab(tabs[next]);tabs[next].focus();
    };
  }
  for(const [name,[id]] of Object.entries(workspacePreferences)){
    if(!id) continue;
    const input=$(id);
    input.onchange=()=>setWorkspacePreference(name,input.type==='checkbox'?String(input.checked):input.value);
    if(name!=='defaultFileView')applyWorkspacePreference(name);
  }
  initializeAssistantModelMenu();
  $('settings-effort').onchange=event=>{
    const value=event.target.value;
    if(value!=='auto')setWorkspacePreference('assistantEffort',value);
    setWorkspacePreference('assistantEffortAuto',String(value==='auto'));
  };
  $('settings-view').value=workspacePreference('defaultFileView');
  if($('settings-theme'))$('settings-theme').onchange=()=>window.synchronousTheme?.set($('settings-theme').value);
  window.addEventListener('storage',event=>{
    if(dialog.open && !$('settings-storage').hidden && ['synchronous.files','synchronous.records'].includes(event.key)){
      renderSettingsMetrics();loadSettingsStorage();
    }
    if(event.key===workspaceTitleKey)updateWorkspaceName();
    if(event.key===displayNameKey)renderAccountIdentity();
    const name=event.key?.replace(/^synchronous\./,'');
    if(Object.hasOwn(workspacePreferences,name))applyWorkspacePreference(name);
  });
  const personalForm=$('settings-model-form'),secret=$('settings-api-key');
  async function updateConnection(disconnect) {
    const controls=[...personalForm.querySelectorAll('button'),$('settings-open-assistant')],status=$('settings-connection-status');
    if(controls[0].disabled)return;
    controls.forEach(b=>b.disabled=true);status.textContent=disconnect?'Disconnecting…':'Checking model access…';
    const body=disconnect?'{}':JSON.stringify({model:$('settings-model-id').value,key:secret.value});
    secret.value='';
    try{
      const response=await fetch('/api/assistant/connection',{method:disconnect?'DELETE':'POST',headers:{'Content-Type':'application/json'},body});
      const result=await response.json();if(!response.ok)throw Error(result.error || 'Could not update the connection.');
      setPersonalModelOption(disconnect ? null : result.model);
      if(disconnect){if(workspacePreference('assistantModel').startsWith('personal:'))setWorkspacePreference('assistantModel','local');$('settings-model-id').value='';}
      if(!disconnect)setWorkspacePreference('assistantModel','personal:'+result.model);
      await loadAssistantModels();
      status.textContent=disconnect?'Disconnected.':result.model+' is connected.';
    }catch(error){status.textContent=error.message;}
    finally{controls.forEach(b=>b.disabled=false);}
  }
  personalForm.onsubmit=event=>{event.preventDefault();updateConnection(false);};
  $('settings-model-disconnect').onclick=()=>updateConnection(true);
  dialog.addEventListener('close',()=>{secret.value='';});
  $('settings-model-refresh').onclick=loadAssistantModels;
  $('settings-connections-refresh').onclick=loadSettingsConnections;
  const memory = $('settings-memory-text'),memoryStatus = $('settings-memory-status');
  function saveMemory(value, status) {
    try {
      workspaceStorage.setItem(assistantMemoryKey,value);
      memory.value=value;
      memoryStatus.textContent=status;
    } catch(error) {memoryStatus.textContent=error.message;}
  }
  $('settings-memory-form').onsubmit=event=>{
    event.preventDefault();
    saveMemory(memory.value.trim(),'Instructions saved.');
  };
  $('settings-memory-clear').onclick=()=>saveMemory('','Instructions cleared.');
  dialog.addEventListener('close',()=>{memoryStatus.textContent='';});
  function setSidebarProfileName(name){
    $('sidebar-profile-name').textContent=name;
    $('sidebar-profile').title=name+' · '+$('sidebar-profile-plan').textContent;
  }
  function renderAccountIdentity(){
    const name=workspaceStorage.getItem(displayNameKey) || window.briqIdentity?.name;
    const email=window.betaAccount?.email || window.briqIdentity?.email;
    const avatar=$('sidebar-profile-avatar');
    const initials=(name || email?.split('@')[0] || '').trim().split(/[\s._-]+/).filter(Boolean).slice(0,2)
      .map(part=>[...part][0].toLocaleUpperCase()).join('');
    avatar.replaceChildren(initials || outlineIcon('profile'));
    libraryPreviews.refreshPeople();
    setSidebarProfileName(name || (window.briqIdentity ? 'Your profile' : email || 'User'));
    $('sidebar-profile').setAttribute('aria-label',email?'Account settings':'Local profile');
    $('settings-account').textContent=name || email || 'Local workspace';
    $('settings-account-mode').textContent=email
      ? name ? 'Signed in as '+email : 'Signed in to the beta workspace.'
      : 'Local workspace. This profile is saved in this browser.';
  }
  renderAccountIdentity();
  const profile=$('settings-profile-form');
  profile.onsubmit=async event=>{
    event.preventDefault();
    const submit=profile.querySelector('button'), status=$('settings-profile-status'), input=$('settings-display-name');
    if(submit.disabled)return;
    submit.disabled=true;
    status.textContent='Saving profile…';
    try{
      const name=input.value.trim();
      if(name)workspaceStorage.setItem(displayNameKey,name);
      else workspaceStorage.removeItem(displayNameKey);
      if(window.betaAccount)await betaFlush();
      input.value=name;
      renderAccountIdentity();
      status.textContent='Profile saved.';
    }catch(error){status.textContent=error.message;}
    finally{submit.disabled=false;}
  };
  $('settings').onclick=()=>openWorkspaceSettings();
  const accountPanel=$('sidebar-account'),profileTrigger=$('sidebar-profile');
  function settingsOption(label,section){
    return button(label,()=>{
      closeProfilePanel();
      openWorkspaceSettings(section);
    },'sidebar-account-option');
  }
  function profileHelpLinks(){
    const repository='https://github.com/rahulpalle/synchronous-office-suite';
    return [['Help','#readme'],['Support','/issues']].map(([label,path])=>{
      const link=element('a',label,'sidebar-account-option');
      link.href=repository+path;
      link.target='_blank';
      link.rel='noopener noreferrer';
      return link;
    });
  }
  function showSignedInProfile(user){
    if(workspaceStaticPreview){
      void loadAssistantModels();
      if(view==='Shared')render();
    }
    const name=workspaceStorage.getItem(displayNameKey) || user;
    const heading=element('strong',name,'sidebar-account-name');
    function quotaOption(label,section,unavailable){
      const option=settingsOption(label,section);
      const indicator=element('small','','sidebar-account-indicator');
      const dial=section==='storage' ? outlineIcon('cloud') : element('span','','sidebar-quota-dial');
      if(section==='storage'){
        const fill=dial.firstElementChild.cloneNode();
        fill.setAttribute('class','sidebar-quota-cloud-fill');
        dial.prepend(fill);
      }
      const value=element('span','100%');
      dial.style.setProperty('--remaining','100%');
      dial.setAttribute('aria-hidden','true');
      indicator.title='Default display. '+unavailable;
      indicator.append(dial,value);
      option.append(indicator);
      return {option,indicator,dial,value};
    }
    const usage=quotaOption('Usage','usage','No AI usage allowance is available for this account.');
    const storage=quotaOption('Storage','storage','No cloud storage allowance is available for this account.');
    if(window.betaAccount){
      void (async()=>{
        try{
          const response=await betaRequest('/beta/storage',{signal:AbortSignal.timeout(10000)});
          const {used,quota}=await response.json();
          if(!Number.isFinite(used) || !Number.isFinite(quota) || quota<=0)return;
          const remaining=Math.max(0,Math.min(100,(1-used/quota)*100));
          storage.dial.style.setProperty('--remaining',remaining+'%');
          const percent=settingsNumbers.format(Math.floor(remaining*10)/10)+'%';
          storage.value.textContent=percent;
          storage.indicator.title=percent+' of cloud storage remaining';
        }catch{
          storage.indicator.title='Could not load cloud storage usage.';
        }
      })();
    }
    accountPanel.replaceChildren(heading,element('hr','','sidebar-account-divider'),
      settingsOption('Profile','profile'),usage.option,storage.option,element('hr','','sidebar-account-divider'),
      settingsOption('Settings'),...profileHelpLinks());
    accountPanel.hidden=false;
    profileTrigger.setAttribute('aria-expanded','true');
    profileTrigger.setAttribute('aria-label','Account menu');
    setSidebarProfileName(name);
  }
  function closeProfilePanel(){
    accountPanel.hidden=true;
    accountPanel.replaceChildren();
    profileTrigger.setAttribute('aria-expanded','false');
  }
  $('sidebar-toggle').addEventListener('click',closeProfilePanel);
  $('sidebar-footer').addEventListener('keydown',event=>{
    if(event.key==='Escape' && !accountPanel.hidden){
      closeProfilePanel();
      profileTrigger.focus();
    }
  });
  $('sidebar-profile').onclick=async()=>{
    if(!accountPanel.hidden){
      closeProfilePanel();
      return;
    }
    const trigger=$('sidebar-profile');
    let user=window.betaAccount?.email;
    trigger.disabled=true;
    try{
      if(!user && workspaceStaticPreview)user=(await fileAccountRequest(null,'session')).user;
    }catch{
      // Keep the sign-in form available if the session check fails.
    }finally{
      trigger.disabled=false;
    }
    if(document.body.classList.contains('sidebar-collapsed'))$('sidebar-toggle').click();
    if(user){
      showSignedInProfile(user);
      return;
    }
    function showAccountForm(mode,title){
      if(!workspaceStaticPreview){
        window.location.assign('https://synchronousoffice.vercel.app/');
        return;
      }
      collabLogin(accountPanel,showSignedInProfile,title,
        (action,query,data)=>fileAccountRequest(null,action,query,data),mode);
      accountPanel.append(button('Back',showOptions,'sidebar-account-option'));
      accountPanel.querySelector('input').focus();
    }
    function showOptions(){
      accountPanel.replaceChildren(
        button('Log in',()=>showAccountForm('login','Log in'),'sidebar-account-option'),
        button('Sign up',()=>showAccountForm('signup','Sign up'),'sidebar-account-option'),
        element('hr','','sidebar-account-divider'));
      accountPanel.append(...profileHelpLinks());
      accountPanel.querySelector('button').focus();
    }
    accountPanel.hidden=false;
    profileTrigger.setAttribute('aria-expanded','true');
    showOptions();
  };
  $('settings-open-assistant').onclick=()=>{
    dialog.close();
    toggleAssistant(true);
  };
}

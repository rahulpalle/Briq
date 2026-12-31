const pluginGroups = {
  Productivity: [
    ['Notion', 'notion.so', 'Pages, databases, and team wikis'],
    ['Google Docs', 'docs.google.com', 'Documents', 'https://docs.google.com/document/'],
    ['Google Sheets', 'sheets.google.com', 'Spreadsheets', 'https://docs.google.com/spreadsheets/'],
    ['Google Slides', 'slides.google.com', 'Presentations', 'https://docs.google.com/presentation/'],
    ['Google Keep', 'keep.google.com', 'Notes and checklists'],
    ['Microsoft Word', 'word.cloud.microsoft', 'Documents'],
    ['Microsoft Excel', 'excel.cloud.microsoft', 'Workbooks'],
    ['Microsoft PowerPoint', 'powerpoint.cloud.microsoft', 'Presentations'],
    ['Microsoft OneNote', 'onenote.com', 'Notebooks'],
    ['Microsoft Loop', 'loop.cloud.microsoft', 'Collaborative pages'],
    ['Microsoft Lists', 'lists.live.com', 'Lists and work tracking'],
    ['Coda', 'coda.io', 'Collaborative docs and tables'],
    ['Airtable', 'airtable.com', 'Tables and databases'],
    ['Miro', 'miro.com', 'Collaborative whiteboards'],
    ['Evernote', 'evernote.com', 'Notes and reference material'],
  ],
  Communication: [
    ['Gmail', 'mail.google.com', 'Email and follow-ups', 'https://mail.google.com/mail/'],
    ['Google Chat', 'chat.google.com', 'Team conversations'],
    ['Microsoft Outlook', 'outlook.cloud.microsoft', 'Email and calendar'],
    ['Microsoft Teams', 'teams.microsoft.com', 'Team conversations and meetings'],
    ['Slack', 'slack.com', 'Channels and team messaging'],
    ['Discord', 'discord.com', 'Community chat and voice'],
    ['Twist', 'twist.com', 'Threaded team conversations'],
    ['Intercom', 'intercom.com', 'Customer messaging'],
    ['Zendesk', 'zendesk.com', 'Customer support and tickets'],
  ],
  Meetings: [
    ['Google Meet', 'meet.google.com', 'Video meetings'],
    ['Zoom', 'zoom.us', 'Video meetings and webinars'],
    ['Webex', 'webex.com', 'Video meetings and calling'],
    ['Loom', 'loom.com', 'Screen and video recordings'],
    ['Whereby', 'whereby.com', 'Browser video rooms'],
  ],
  Scheduling: [
    ['Google Calendar', 'calendar.google.com', 'Events and schedules'],
    ['Calendly', 'calendly.com', 'Booking and schedules'],
    ['Cal.com', 'cal.com', 'Shared scheduling links'],
    ['Doodle', 'doodle.com', 'Group scheduling polls'],
  ],
  Files: [
    ['Google Drive', 'drive.google.com', 'Files and shared drives'],
    ['Microsoft OneDrive', 'onedrive.live.com', 'Personal and shared files'],
    ['Microsoft SharePoint', 'sharepoint.com', 'Team sites and shared libraries', 'https://m365.cloud.microsoft/apps/'],
    ['Dropbox', 'dropbox.com', 'File storage and sharing'],
    ['Box', 'box.com', 'Content storage and sharing'],
    ['WeTransfer', 'wetransfer.com', 'Large file transfers'],
    ['Egnyte', 'egnyte.com', 'Business file storage'],
  ],
  Design: [
    ['Figma', 'figma.com', 'Design files and prototypes', 'https://www.figma.com/files/'],
    ['Canva', 'canva.com', 'Designs, graphics, and templates'],
    ['Google Vids', 'vids.google.com', 'Video creation'],
    ['Google Drawings', 'drawings.google.com', 'Diagrams and drawings', 'https://docs.google.com/drawings/'],
    ['Microsoft Whiteboard', 'whiteboard.microsoft.com', 'Shared whiteboards'],
    ['Microsoft Visio', 'visio.cloud.microsoft', 'Diagrams'],
    ['Microsoft Clipchamp', 'clipchamp.com', 'Video editing'],
    ['Adobe Express', 'express.adobe.com', 'Graphics and creative templates'],
    ['Framer', 'framer.com', 'Site design and publishing'],
    ['Webflow', 'webflow.com', 'Visual site building'],
    ['Penpot', 'penpot.app', 'Design and prototyping'],
    ['Unsplash', 'unsplash.com', 'Photography library'],
  ],
  'Task planning': [
    ['Google Tasks', 'tasks.google.com', 'Personal tasks'],
    ['Microsoft Planner', 'planner.cloud.microsoft', 'Team plans and tasks'],
    ['Microsoft To Do', 'to-do.live.com', 'Personal task lists'],
    ['Asana', 'asana.com', 'Projects and work planning'],
    ['Trello', 'trello.com', 'Boards and tasks'],
    ['Linear', 'linear.app', 'Issues and product planning'],
    ['Jira', 'atlassian.com', 'Issue tracking and work planning', 'https://www.atlassian.com/software/jira'],
    ['ClickUp', 'clickup.com', 'Tasks, docs, and work planning'],
    ['Monday.com', 'monday.com', 'Projects and workflows'],
    ['Basecamp', 'basecamp.com', 'Projects and team coordination'],
    ['Todoist', 'todoist.com', 'Tasks and to-do lists'],
  ],
  Forms: [
    ['Google Forms', 'forms.google.com', 'Forms and surveys', 'https://docs.google.com/forms/'],
    ['Microsoft Forms', 'forms.office.com', 'Forms and surveys'],
    ['Typeform', 'typeform.com', 'Forms and surveys'],
    ['Tally', 'tally.so', 'Online forms'],
    ['Jotform', 'jotform.com', 'Forms and submissions'],
    ['SurveyMonkey', 'surveymonkey.com', 'Surveys and feedback'],
  ],
  Commerce: [
    ['Shopify', 'shopify.com', 'Storefront, products, and orders', 'https://admin.shopify.com/'],
    ['Stripe', 'stripe.com', 'Payments and billing'],
    ['Square', 'squareup.com', 'Payments and point of sale'],
    ['WooCommerce', 'woocommerce.com', 'Online storefronts'],
    ['BigCommerce', 'bigcommerce.com', 'Online commerce'],
  ],
  Development: [
    ['Google Sites', 'sites.google.com', 'Team sites'],
    ['Microsoft Power Apps', 'make.powerapps.com', 'Business apps'],
    ['GitHub', 'github.com', 'Code repositories and issues'],
    ['GitLab', 'gitlab.com', 'Repositories and delivery pipelines'],
    ['Bitbucket', 'bitbucket.org', 'Git repositories'],
    ['Postman', 'postman.com', 'API collaboration and testing'],
    ['Vercel', 'vercel.com', 'Web deployments'],
  ],
  Automation: [
    ['Microsoft Power Automate', 'make.powerautomate.com', 'Workflow automation'],
    ['Zapier', 'zapier.com', 'App automation'],
    ['Make', 'make.com', 'Visual workflows'],
    ['n8n', 'n8n.io', 'Workflow automation'],
  ],
  Analytics: [
    ['Microsoft Power BI', 'app.powerbi.com', 'Reports and dashboards'],
    ['Tableau', 'tableau.com', 'Data visualization and dashboards'],
  ],
};

const directoryPluginUrls = new Set(Object.values(additionalPluginGroups).flat().map(([, , , url]) => url));
for (const [group, apps] of Object.entries(additionalPluginGroups)) {
  (pluginGroups[group] ??= []).push(...apps);
}

const pluginApps = Object.entries(pluginGroups).flatMap(([group, apps]) =>
  apps.map(([name, domain, description, url]) => ({
    group, name, domain, description, url: url || 'https://' + domain
  })));
// Connect only on a user's explicit request. Never proxy user-selected hosts through Briq.
const pluginServers=(()=>{
  const prefix='briq.pluginServer.';
  const profiles=new Map(),credentials=new Map();
  const methods={none:'No authentication',bearer:'Bearer token',key:'X-API-Key',basic:'Username and password'};
  const isServer=app=>directoryPluginUrls.has(app.url);
  const storageKey=app=>prefix+encodeURIComponent(app.name);

  function validate(raw,method){
    let url;
    try{url=new URL(raw);}catch{throw Error('Enter a full HTTPS URL.');}
    const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if(url.protocol!=='https:' && !(local && url.protocol==='http:'))throw Error('Use HTTPS, or HTTP on localhost for testing.');
    if(url.origin===location.origin || url.username || url.password || url.search || url.hash)
      throw Error('Use an external API endpoint without login details, query parameters or a fragment.');
    if(!Object.hasOwn(methods,method))throw Error('Choose an authentication method.');
    return {url:url.href,method};
  }
  function profile(app){
    if(!isServer(app))return null;
    if(!profiles.has(app.name)){
      let saved=null;
      try{
        const data=JSON.parse(workspaceStorage.getItem(storageKey(app)));
        if(data && Number.isFinite(data.checked))saved={...validate(data.url,data.method),checked:data.checked};
      }catch{}
      profiles.set(app.name,saved);
    }
    return profiles.get(app.name);
  }
  function status(app){
    const saved=profile(app);
    return {connected:!!saved,server:true,configured:true,host:saved?new URL(saved.url).host:''};
  }
  function refresh(app){
    if(!$('plugin-catalog').hidden)renderPluginCatalog();
    if(selectedPlugin?.name===app.name && !$('plugin-detail').hidden)renderPluginDetail(app);
  }
  window.addEventListener('storage',event=>{
    if(event.key && !event.key.startsWith(prefix))return;
    for(const app of pluginApps){
      if(!isServer(app) || (event.key && storageKey(app)!==event.key))continue;
      profiles.delete(app.name);
      credentials.delete(app.name);
      if(event.key){refresh(app);return;}
    }
    if(!$('plugin-catalog').hidden)renderPluginCatalog();
  });
  function headersFor(method,user,secret){
    if(method==='none')return {};
    if(!secret || /[\r\n]/.test(secret))throw Error('Enter your credential.');
    if(method==='key')return {'X-API-Key':secret};
    if(method==='bearer')return {Authorization:'Bearer '+secret};
    if(!user || user.includes(':'))throw Error('Enter a username without a colon.');
    const bytes=new TextEncoder().encode(user+':'+secret);
    return {Authorization:'Basic '+btoa(String.fromCharCode(...bytes))};
  }
  async function read(config,headers,signal){
    const response=await fetch(config.url,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',
      referrerPolicy:'no-referrer',cache:'no-store',headers:{Accept:'application/json',...headers},signal});
    if(!response.ok){
      if([401,403].includes(response.status))throw Error('Access denied. Check your credentials and read permission.');
      throw Error('The server returned HTTP '+response.status+'. Check the endpoint.');
    }
    if(!response.body || !/^application\/(?:[\w.-]+\+)?json\b/i.test(response.headers.get('content-type')||''))
      throw Error('Use a JSON API endpoint instead of the website or sign-in page.');
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let bytes=0,raw='';
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>2097152){await reader.cancel();throw Error('Choose a smaller endpoint. The preview limit is 2 MB.');}
      raw+=decoder.decode(value,{stream:true});
    }
    let data;
    try{data=JSON.parse(raw+decoder.decode());}catch{throw Error('The response was not valid JSON.');}
    if(!data || typeof data!=='object' || data.error || data.errors?.length || data.success===false || data.ok===false)
      throw Error('The API did not return a usable record or list.');
    const rows=Array.isArray(data)?data:[data.items,data.results,data.data,data.value,data.entries,data.records].find(Array.isArray) || [data];
    // Display only conventional labels, never a raw JSON dump.
    const labels=rows.slice(0,20).map(item=>{
      const value=[item?.title,item?.name,item?.displayName,item?.label,item?.subject].find(v=>typeof v==='string');
      return value?.slice(0,160);
    }).filter(Boolean);
    return {count:rows.length,labels};
  }

  function open(app){
    const {body,dialog}=mailDialog(app.name+' server');
    let saved=profile(app);
    const form=element('form','','plugin-credentials plugin-server');
    const current=()=>dialog.open && body.isConnected;
    let controller;
    const cancel=()=>{controller?.abort();secret.value='';};
    dialog.addEventListener('close',cancel,{once:true});
    const intro=element('p','Connect directly from this browser. Use a read-only JSON endpoint on a server you trust.');
    const url=field('API endpoint','input',saved?.url || '',form);
    url.type='url';url.placeholder='https://your-server.example/api/items';url.required=true;
    url.autocomplete='off';url.spellcheck=false;url.maxLength=2048;
    const method=field('Authentication','select','',form);
    for(const [value,title] of Object.entries(methods))method.add(new Option(title,value));
    method.value=saved?.method || 'none';
    const user=field('Username','input','',form);
    const secret=field('Credential','input','',form);
    secret.type='password';secret.autocomplete='new-password';secret.maxLength=8192;user.maxLength=256;
    const help=element('small');
    const outcome=element('p');
    outcome.setAttribute('role','status');
    const preview=element('ul','','plugin-server-preview');
    const actions=element('div','','plugin-server-actions');
    const submit=element('button','','primary');
    submit.type='submit';
    const same=()=>saved && url.value===saved.url && method.value===saved.method;
    const cached=()=>same() && credentials.get(app.name);
    function update(){
      const auth=method.value!=='none';
      user.parentElement.hidden=method.value!=='basic';
      secret.parentElement.hidden=!auth;
      secret.placeholder=cached()?'Leave blank to reuse this page’s credential':methods[method.value];
      submit.textContent=same()?'Refresh preview':saved?'Test and update':'Test and connect';
      help.textContent='Briq saves the endpoint and method after a successful test. '+(auth?'Credentials stay in this page’s memory. Re-enter them after reload. ':'')+'Never put secrets in the URL.';
      preview.replaceChildren();
      outcome.textContent='';
    }
    url.oninput=method.onchange=()=>{user.value='';secret.value='';update();};
    update();
    actions.append(submit);
    if(saved)outcome.textContent='Last verified '+new Date(saved.checked).toLocaleString()+'.';
    const disconnect=button('Disconnect',()=>{
      try{workspaceStorage.removeItem(storageKey(app));}
      catch{outcome.textContent='Could not remove the saved endpoint.';return;}
      cancel();credentials.delete(app.name);profiles.delete(app.name);
      dialog.close();refresh(app);
    },'flat');
    disconnect.hidden=!saved;
    actions.append(disconnect);
    form.append(help,actions,outcome,preview);
    body.append(intro,form);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      preview.replaceChildren();
      controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),12000);
      const controls=[submit,url,method,user,secret];
      try{
        const config=validate(url.value.trim(),method.value);
        const headers=(!secret.value && !user.value && cached()) || headersFor(method.value,user.value,secret.value);
        secret.value='';user.value='';
        controls.forEach(control=>control.disabled=true);
        outcome.textContent='Checking '+new URL(config.url).host+'…';
        const result=await read(config,headers,controller.signal);
        if(!current() || controller.signal.aborted)return;
        const entry={...config,checked:Date.now()};
        try{workspaceStorage.setItem(storageKey(app),JSON.stringify(entry));}
        catch{throw Error('Server responded, but Briq could not save the connection.');}
        profiles.set(app.name,entry);
        if(config.method==='none')credentials.delete(app.name);
        else credentials.set(app.name,headers);
        saved=entry;
        url.value=entry.url;
        disconnect.hidden=false;
        update();
        outcome.textContent='Connected · '+result.count+' record'+(result.count===1?'':'s')+' returned';
        for(const label of result.labels)preview.append(element('li',label));
        refresh(app);
      }catch(error){
        if(!current())return;
        outcome.textContent=controller.signal.aborted?'Server timed out.':error instanceof TypeError
          ? 'Cannot reach this API. Check the URL, certificate and browser network permission. Allow CORS for '+location.origin+' and avoid redirects.'
          : error.message;
      }finally{
        clearTimeout(timeout);
        controls.forEach(control=>control.disabled=false);
      }
    };
    url.focus();
  }
  // A private preview can read the existing connection, never its URL or headers.
  function preview(app){
    const saved=profile(app);
    if(!saved)return;
    function verify(signal){
      signal?.throwIfAborted();
      if(profile(app)!==saved)throw Error('The connection changed. Reopen the preview.');
    }
    return {verify,async load(signal){
      verify(signal);
      const headers=credentials.get(app.name);
      if(saved.method!=='none'&&!headers)throw Error('Reconnect '+app.name+' in Plugins in this tab to preview records.');
      const result=await read(saved,headers,AbortSignal.any([signal,AbortSignal.timeout(12000)]));
      verify(signal);
      return result;
    }};
  }
  return {isServer,status,open,preview};
})();

const pluginStorageKey = 'synchronous.addedApps';
let addedPlugins;
try {
  addedPlugins = new Set(JSON.parse(workspaceStorage.getItem(pluginStorageKey) ?? '[]'));
} catch {
  addedPlugins = new Set();
}
let pluginCategory = 'All apps';
let selectedPlugin;
let pluginSort = 'By category';
const pluginPageSize = 96;
let pluginPageLimit = pluginPageSize;
let pluginResultsKey = '';
const pluginReaders = new Map([
  ['Airtable',['airtable','accessible bases','token']],
  ['Basecamp',['basecamp','projects','token']],
  ['BigCommerce',['bigcommerce','catalog products','token']],
  ['Bitbucket',['bitbucket','workspace repositories','token']],
  ['Cal.com',['calcom','event types','token']],
  ['Calendly',['calendly','your profile name','token']],
  ['ClickUp',['clickup','authorized workspaces','token']],
  ['Coda',['coda','documents','token']],
  ['Egnyte',['egnyte','folders under Shared','token']],
  ['Figma',['figma','team projects','token']],
  ['Framer',['framer','CMS collections','token']],
  ['Google Keep',['keep','note titles','token']],
  ['Intercom',['intercom','tags','token']],
  ['Jira',['jira','projects','token']],
  ['Jotform',['jotform','forms','token']],
  ['Make',['make','organizations','token']],
  ['Microsoft Lists',['lists','SharePoint site lists','token']],
  ['Microsoft Power Apps',['powerapps','environment apps','token']],
  ['Microsoft Power Automate',['automate','cloud flows','token']],
  ['Microsoft Power BI',['powerbi','reports in My workspace','token']],
  ['Miro',['miro','boards','token']],
  ['Monday.com',['monday','boards','token']],
  ['n8n',['n8n','cloud workflows','token']],
  ['Penpot',['penpot','your profile name','token']],
  ['Postman',['postman','collections','token']],
  ['Shopify',['shopify','store products','token']],
  ['Square',['square','business locations','token']],
  ['Stripe',['stripe','products','token']],
  ['SurveyMonkey',['surveymonkey','surveys','token']],
  ['Tableau',['tableau','site workbooks','token']],
  ['Tally',['tally','forms','token']],
  ['Trello',['trello','boards','token']],
  ['Twist',['twist','workspaces','token']],
  ['Unsplash',['unsplash','your profile name','token']],
  ['Vercel',['vercel','projects','token']],
  ['Webex',['webex','rooms','token']],
  ['Webflow',['webflow','sites','token']],
  ['Whereby',['whereby','meeting rooms','token']],
  ['WooCommerce',['woo','products','token']],
  ['Zapier',['zapier','Zaps','token']],
  ['Zendesk',['zendesk','ticket subjects','token']],

  ['Zoom',['zoom','your scheduled meetings']],
  ['Typeform',['typeform','your forms']],
  ['Slack',['slack','public channel names and purposes']],
  ['Discord',['discord','servers you belong to']],
  ['Box',['box','top-level files and folders']],
  ['Canva',['canva','design titles']],
  ['Dropbox',['dropbox','top-level files and folders']],
  ['Linear',['linear','your assigned issues']],
  ['Todoist',['todoist','your active tasks']],
  ['GitHub',['github','public repositories you have access to']],
  ['GitLab',['gitlab','your GitLab.com projects']],
  ['Asana',['asana','your workspaces']],
  ['Google Tasks',['googletasks','task lists and tasks']],
  ['Google Chat',['googlechat','spaces you belong to']],
  ['Google Meet',['googlemeet','meeting records and start times']],
  ['Microsoft To Do',['todo','task lists and tasks']],
  ['Microsoft Planner',['planner','tasks assigned to you']],
  ['Microsoft Teams',['teams','teams you joined']],
  ['Microsoft SharePoint',['sharepoint','sites you follow']]
]);

function pluginCredentialForm(app,state,root,dialog){
  const key=pluginAccountKeys.get(app.name);
  const form=element('form','','plugin-credentials');
  const message=element('p');
  message.setAttribute('role','status');
  const add=(name,type)=>{
    const label=element('label',name);
    const input=element('input');
    input.type=type;
    input.autocomplete=type==='password'?'new-password':'off';
    input.required=true;
    input.spellcheck=false;
    label.append(input);
    form.append(label);
    return input;
  };
  form.append(element('p','Use a read-only credential for your own account. Briq sends it to '+(state.site || app.name)+' and keeps the connection active for up to 8 hours. Disconnect to remove it sooner.'));
  const fields=state.fields.map(name=>add(name,'text'));
  const credential=add(state.credential,'password');
  const submit=element('button','Connect '+app.name,'primary');
  submit.type='submit';
  form.append(message,submit);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    message.textContent='Checking access…';
    const request=accountRequest(key,'authorize',{secret:credential.value.trim(),fields:fields.map(field=>field.value.trim())});
    credential.value='';
    try{
      const preview=await request;
      await refreshPluginAccounts();
      if(root.isConnected && dialog.open)browsePluginRecords(app,preview);
    }catch(error){
      message.textContent=error.message;
      submit.disabled=false;
    }
  };
  root.append(form);
}

async function browsePluginRecords(app,preview) {
  const [key,description]=pluginReaders.get(app.name);
  const {body,dialog}=mailDialog(app.name);
  const current=()=>body.isConnected && dialog.open;
  async function load(list='',title='') {
    body.replaceChildren(element('p','Loading…'));
    try {
      const result=preview || await accountRequest(key,'list'+(list?'?list='+encodeURIComponent(list):''));
      preview=null;
      if(!current())return;
      body.replaceChildren();
      if(list)body.append(button('Back to lists',()=>load(),'flat'),element('h3',title));
      const results=element('div','','account-results');
      const draw=query=>{
        results.replaceChildren();
        for(const item of result.items){
          const label=[item.title,item.detail,item.date].filter(Boolean).join(' · ');
          if(!label.toLowerCase().includes(query.toLowerCase()))continue;
          const row=element('div','','account-entry');
          row.append(item.list ? button(label,()=>load(item.list,item.title),'flat') : element('span',label));
          results.append(row);
        }
        if(!results.children.length)results.append(element('p',query?'No matching records.':'No records returned.'));
      };
      body.append(accountSearch('Search loaded records',draw),results);
      draw('');
      if(result.preview)body.append(element('p','Showing up to 100 records from the first page.'));
      if(result.partial)body.append(element('p','Only the first page is shown. Open '+app.name+' to see more.'));
    } catch(error) {
      if(current())body.replaceChildren(element('p',error.message),button('Try again',()=>load(list,title)));
    }
  }
  const root=element('div','','account-workspace');
  body.replaceWith(root);
  root.append(element('p','Read-only access to '+description+'.'),body);
  if(key==='framer')root.append(button('Import CMS CSV',()=>pluginFileImport(app)));
  if(key==='keep')root.append(button('Import Google Takeout JSON',()=>{dialog.close();importKeepNotes();}));
  try {
    const state=await accountRequest(key,'status');
    if(!current())return;
    if(pluginReaders.get(app.name)[2]==='token' && !state.credential){
      root.append(element('p','Update the Briq server before connecting this app.'));
    }else if(state.setup){
      root.append(element('p','Set '+state.setup+' to the HTTPS origin of your installation on the Briq server.'));
    }else if(state.credential && !state.connected){
      pluginCredentialForm(app,state,root,dialog);
    }else if(!state.configured){
      root.append(element('p','Register this callback and configure the provider credentials on the server.'),
        element('code',location.origin+cloudEndpoint(key,'callback')));
    }else if(!state.connected){
      root.append(button('Connect '+app.name,()=>assignWorkspaceLocation(cloudEndpoint(key,'connect')),'primary'));
    }else{
      root.append(button('Disconnect '+app.name,async event=>{
        const control=event.currentTarget;
        control.disabled=true;
        try {
          await accountRequest(key,'disconnect',{});
          if(current())dialog.close();
          await refreshPluginAccounts();
        }catch(error){control.disabled=false;if(current())root.append(element('p',error.message));}
      }));
      await load();
    }
  }catch(error){if(current())body.append(element('p',error.message));}
}
const pluginAccountKeys = new Map([
  ...Array.from(pluginReaders,([name,[key]])=>[name,key]),
  ['Google Drive', 'drive'], ['Microsoft OneDrive', 'onedrive'],
  ['Gmail', 'gmail'], ['Microsoft Outlook', 'outlook'],
  ['Google Calendar', 'google'], ['Microsoft OneNote', 'onenote'], ['Notion', 'notion']
]);
// These browse files through the Drive or OneDrive account already used by the workspace.
const fileConnectors = new Map([
  ['Microsoft Loop',{account:'onedrive',kind:'loop',browseOnly:true}],
  ['Microsoft Whiteboard',{account:'onedrive',kind:'whiteboard',browseOnly:true}],
  ['Microsoft Clipchamp',{account:'onedrive',kind:'clipchamp',browseOnly:true}],
  ['Google Forms', {account:'drive', kind:'form', browseOnly:true}],
  ['Google Sites', {account:'drive', kind:'site', browseOnly:true}],
  ['Google Vids', {account:'drive', kind:'vid', browseOnly:true}],
  ['Google Docs', {account:'drive', kind:'document'}],
  ['Google Sheets', {account:'drive', kind:'spreadsheet'}],
  ['Google Slides', {account:'drive', kind:'presentation'}],
  ['Google Drawings', {account:'drive', kind:'drawing'}],
  ['Microsoft Word', {account:'onedrive', kind:'document'}],
  ['Microsoft Excel', {account:'onedrive', kind:'spreadsheet'}],
  ['Microsoft PowerPoint', {account:'onedrive', kind:'presentation'}],
  ['Microsoft Visio', {account:'onedrive', kind:'drawing'}]
]);
let pluginAccounts = {};
let pluginAccountsRequest = 0;

const pluginImports=new Map([
  ['Doodle',['.xlsx,.xls','Import your exported group poll workbook into Briq.']],
  ['Microsoft Forms',['.xlsx','Import the Excel workbook exported from Responses.']],
  ['Adobe Express',['.pdf','Import your design as a PDF after downloading it from Adobe Express.']],
  ['Framer',['.csv','Import a CSV export of a Framer CMS collection into Sheets.']],
  ['Evernote',['.enex','Import note titles and plain text from an ENEX export. Formatting, attachments and tags are excluded.']],
  ['WeTransfer',['.csv,.txt,.md,.pdf,.docx,.xlsx,.pptx,.odt,.ods,.odp','Download and unzip your transfer first. Choose the documents to import.']]
]);
function pluginTransferLabel(app){
  if(app.name==='Loom')return 'Watch a Loom recording';
  return pluginImports.has(app.name) && !pluginReaders.has(app.name)?'Import from '+app.name:'';
}
scoutCatalog.registerDirectory({readers:pluginReaders,files:fileConnectors,selfHosted:pluginServers.isServer,transfer:pluginTransferLabel});
function readEvernoteExport(xml){
  if(/<!ENTITY/i.test(xml))throw Error('Unsupported ENEX declaration.');
  const parse=value=>new DOMParser().parseFromString(value.replace(/<!DOCTYPE[^>]*>/gi,''),'application/xml');
  const doc=parse(xml);
  if(doc.documentElement.localName!=='en-export' || doc.querySelector('parsererror'))throw Error('Choose a valid ENEX export.');
  const notes=[...doc.querySelectorAll('en-export > note')];
  if(!notes.length || notes.length>500)throw Error('Choose an export containing 1 to 500 notes.');
  return notes.map(note=>{
    const title=note.querySelector('title')?.textContent.trim() || 'Evernote note';
    const enml=note.querySelector('content')?.textContent || '';
    const content=parse(enml.replaceAll('&nbsp;','&#160;'));
    if(content.documentElement.localName!=='en-note' || content.querySelector('parsererror'))throw Error('Could not read the note “'+title+'”.');
    for(const block of content.querySelectorAll('br,div,p,li,tr,h1,h2,h3'))block.after('\n');
    for(const todo of content.querySelectorAll('en-todo'))todo.replaceWith(todo.getAttribute('checked')==='true'?'[x] ':'[ ] ');
    return new File([content.documentElement.textContent.trim()],title+'.txt',{type:'text/plain'});
  });
}
function pluginFileImport(app){
  const [accept,description]=pluginImports.get(app.name);
  const {body,dialog}=mailDialog('Import from '+app.name);
  const input=element('input');
  input.type='file';
  input.accept=accept;
  input.multiple=app.name==='WeTransfer';
  input.ariaLabel='Choose files';
  const status=element('p');
  status.setAttribute('role','status');
  const submit=button('Import into Briq',async()=>{
    submit.disabled=true;
    try{
      let uploads=[...input.files];
      if(!uploads.length || uploads.some(file=>!accept.split(',').some(ext=>file.name.toLowerCase().endsWith(ext))))
        throw Error('Choose a supported file ('+accept+').');
      if(app.name==='Evernote'){
        if(uploads[0].size>16*1024*1024)throw Error('Choose an ENEX file under 16 MB.');
        uploads=readEvernoteExport(await uploads[0].text());
      }
      if(!body.isConnected || !dialog.open)return;
      const destination=folder;
      const run=()=>importWorkspaceSelection(uploads,destination,false);
      dialog.close();
      if(closeEditor(run))await run();
    }catch(error){status.textContent=error.message;submit.disabled=false;}
  },'primary');
  body.append(element('p',description),input,status,submit);
}
function watchLoomRecording(){
  const {body}=mailDialog('Watch a Loom recording');
  const input=element('input');
  input.type='url';
  input.placeholder=input.ariaLabel='Loom share URL';
  const result=element('div');
  body.append(input,button('Load recording',()=>{
    let id;
    try{
      const url=new URL(input.value);
      if(['https://www.loom.com','https://loom.com'].includes(url.origin))
        id=/^\/(?:share|embed)\/([a-zA-Z0-9_-]{8,80})\/?$/.exec(url.pathname)?.[1];
    }catch{}
    if(!id){result.textContent='Enter a Loom share or embed link.';return;}
    const frame=element('iframe');
    frame.title='Loom recording';
    frame.referrerPolicy='no-referrer';
    frame.allowFullscreen=true;
    frame.src='https://www.loom.com/embed/'+id;
    frame.style.cssText='width:100%;aspect-ratio:16/9;border:0';
    result.replaceChildren(frame,providerLink('https://www.loom.com/share/'+id,'Open in Loom'));
  },'primary'),result);
}

function hasPluginIntegration(app) {
  return pluginAccountKeys.has(app.name) || fileConnectors.has(app.name) || Boolean(pluginTransferLabel(app));
}
function pluginConnection(app) {
  if(pluginServers.isServer(app))return pluginServers.status(app);
  return pluginAccounts[fileConnectors.get(app.name)?.account || pluginAccountKeys.get(app.name)];
}
function mailConnector(app) {
  return workspaceHasProviderAPI && ['Gmail', 'Microsoft Outlook'].includes(app.name);
}
function pluginStatus(app) {
  if(pluginTransferLabel(app))return app.name==='Loom'?'Recording embed':'File import';
  const account = pluginConnection(app);
  if(account?.server)return account.connected?'Server · '+account.host:'Self-hosted';
  if (account?.connected) {
    const count = Array.isArray(account.mailboxes) ? account.mailboxes.length : 0;
    if (count > 1) return count + ' connected accounts';
    return account.email ? 'Connected · ' + account.email : 'Connected account';
  }
  if (fileConnectors.has(app.name) && workspaceHasProviderAPI) return account?.configured ? 'Available to connect' : 'Needs a connected account';
  if (mailConnector(app)) return account?.configured ? 'Available to connect' : 'Needs server setup';
  if (hasPluginIntegration(app) && !account?.configured) return 'Needs server setup';
  if (addedPlugins.has(app.name)) return 'Added shortcut';
  return account?.configured ? 'Available to connect' : 'Available shortcut';
}
function openFileConnector(app) {
  const connector = fileConnectors.get(app.name);
  if (!connector) return false;
  browseCloudFiles(connector.account, {kind:connector.kind, title:app.name});
  return true;
}
function showSourceApps(title,domains){
  const {dialog,body}=mailDialog(title);
  body.classList.add('mailbox-picker');
  for(const domain of domains){
    const app=pluginApps.find(entry=>entry.domain===domain);
    if(!app)continue;
    const added=addedPlugins.has(app.name);
    const row=button('',()=>{
      dialog.close();
      if(added)openPluginDetail(app);
      else confirmPluginAdd(app);
    },'mailbox-choice');
    const icon=element('img');
    icon.src=pluginLogo(app);
    icon.alt='';
    const label=element('span',app.name);
    label.append(element('small',pluginStatus(app)));
    row.append(icon,label,outlineIcon(added?'next':'plus'));
    body.append(row);
  }
  const manage=button('',()=>{
    dialog.close();
    openWorkspaceSettings('connections');
  },'mailbox-choice');
  manage.append(outlineIcon('profile'),element('span','Manage connections'),outlineIcon('next'));
  body.append(manage);
}

function confirmPluginAdd(app) {
  if(pluginServers.isServer(app))return pluginServers.open(app);
  if(app.name==='Loom')return watchLoomRecording();
  if(pluginImports.has(app.name) && !pluginReaders.has(app.name))return pluginFileImport(app);
  const file = fileConnectors.get(app.name);
  const key = file?.account || pluginAccountKeys.get(app.name);
  const account = pluginConnection(app);
  if(key && !workspaceHasProviderAPI)return workspaceAlert('Open your Personal workspace on the Briq server to connect this app.');
  if(pluginReaders.get(app.name)?.[2]==='token')return browsePluginRecords(app);
  if(pluginReaders.has(app.name) && !account?.configured)return browsePluginRecords(app);
  if(key && !account?.configured && !file && !mailConnector(app) && workspaceHasProviderAPI)return managePluginAccount(app);
  const connects = workspaceHasProviderAPI && key && (account?.configured || file || mailConnector(app));
  showAppConfirmation((connects ? 'Connect ' : 'Add ') + app.name, app.name, pluginLogo(app), () => {
    if (!connects) return setPluginAdded(app, true);
    if (!account?.configured || account.connected) return pluginAccountAction(app);
    const connect = () => {
      if (driveService(key)) {
        rememberCloudReturn({view,provider:key,kind:file?.kind || '',title:file ? app.name : ''});
      }
      const url = key === 'google' ? '/api/calendars/google/connect' :
        key === 'onenote' ? '/api/onenote/connect' : key === 'notion' ? '/api/notion/connect' : cloudEndpoint(key,'connect');
      assignWorkspaceLocation(url);
    };
    if (closeEditor(connect)) connect();
  });
}

function pluginAccountAction(app) {
  if(pluginServers.isServer(app))return pluginServers.open(app);
  if(pluginReaders.has(app.name))return browsePluginRecords(app);
  if (fileConnectors.has(app.name)) return openFileConnector(app);
  if (mailConnector(app)) {
    if (pluginConnection(app)?.connected) {
      activeMailbox = pluginAccountKeys.get(app.name);
      activeMailConnection = null;
      return navigate('Email');
    }
    return openMailConnections();
  }
  if (pluginConnection(app)?.connected) return openWorkspaceSettings('connections');
  return managePluginAccount(app);
}

async function refreshPluginAccounts(signal) {
  if (!workspaceHasProviderAPI) return;
  const request = ++pluginAccountsRequest;
  try {
    const deadline=AbortSignal.timeout(10000);
    const response = await fetch('/api/accounts/status', {cache:'no-store', signal:signal instanceof AbortSignal?AbortSignal.any([signal,deadline]):deadline});
    const accounts = response.ok ? await response.json() : {};
    if (request !== pluginAccountsRequest) return response.ok ? accounts : undefined;
    const changed = [...pluginAccountKeys.values()].some(key =>
      accounts[key]?.connected !== pluginAccounts[key]?.connected ||
      accounts[key]?.configured !== pluginAccounts[key]?.configured);
    pluginAccounts = accounts;
    if(changed && !$('plugin-catalog').hidden)renderPluginCatalog();
    if(changed && selectedPlugin && !$('plugin-detail').hidden)renderPluginDetail(selectedPlugin);
    return response.ok ? accounts : undefined;
  } catch {
    // Shortcut management is still available if account status cannot load.
  }
}

function pluginLogo(app) {
  const logo = directoryPluginUrls.has(app.url) ? workspaceDirectoryIcons[app.name] : workspaceAppIcons[app.domain];
  if (logo) return logo;
  // Keep directory entries usable offline even without a bundled brand mark.
  const initials = (app.name.match(/[a-z0-9]/gi) || []).slice(0, 2).join('').toUpperCase() || '?';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48">
    <rect width="48" height="48" rx="11" fill="#587595"/>
    <text x="24" y="32" text-anchor="middle" font-family="sans-serif" font-size="21" font-weight="bold" fill="white">${initials}</text>
  </svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

function pluginIcon(app) {
  const icon = element('span', '', 'plugin-icon');
  icon.setAttribute('aria-hidden', 'true');
  const image = element('img');
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.width = image.height = 36;
  image.dataset.appLogo = app.name;
  image.src = pluginLogo(app);
  icon.append(image);
  return icon;
}

function pluginIdentity(app) {
  const identity = element('span', '', 'plugin-identity');
  const connection=pluginConnection(app);
  identity.append(element('strong', app.name), element('span', connection?.server && connection.connected?connection.host:app.description));
  return identity;
}

function setPluginAdded(app, add) {
  const next = new Set(addedPlugins);
  if (add) next.add(app.name);
  else next.delete(app.name);
  try {
    workspaceStorage.setItem(pluginStorageKey, JSON.stringify([...next]));
  } catch {
    workspaceAlert('The browser could not save your apps.');
    return;
  }
  addedPlugins = next;
  renderPluginCatalog();
  if(selectedPlugin?.name===app.name)renderPluginDetail(app);
}

const pluginScoutExamples = {
  Gmail: [
    'Read the last five messages in this thread and tell me what we decided, what is still open, and who I owe a reply.',
    'Draft a reply to this audit request. Confirm which documents we can share and ask when the rest are due.',
    'Turn this customer escalation into an action tracker. Include the owner, deadline, and source message for each item.'
  ],
  Krayin: [
    'Review this sales pipeline. Flag deals that have stalled and suggest one next action for each account owner.',
    'Turn these discovery call notes into a personal follow-up email with the buyer’s priorities and an agreed next step.',
    'Use this deal history to brief the new account owner on contacts, commitments, and risks before their first call.'
  ],
  'Google Meet': [
    'Turn the Google Meet notes I paste below into a short recap with decisions, owners, and due dates.',
    'Draft an agenda from the open questions in the meeting notes I paste below. Allocate time and list who should prepare each item.',
    'Draft a follow-up email from the meeting notes I paste below. Include confirmed next steps and questions that need an answer.'
  ],
  'Google Drive': ['Compare the documents I attach from Google Drive. List agreements, conflicting details, and open questions.'],
  'Google Calendar': ['Use the events I paste below to flag conflicts, group meetings by project, and find two focus blocks.'],
  Slack: ['Turn the Slack notes I paste below into a handoff with decisions, owners, and follow-ups.'],
  GitHub: ['Turn the pull request summaries I paste below into release notes grouped by features, fixes, and breaking changes.'],
  Figma: ['Turn the Figma review notes I paste below into an implementation checklist with states and acceptance criteria.'],
  Notion: [
    'Turn the Notion project notes I paste below into a brief with decisions, owners, and next steps.',
    'Import the shared Notion pages for this project and list decisions, owners, and open questions.',
    'Turn this Notion database into a status table with the owner and next action for each row.'
  ]
};

const pluginCategoryPrompts = {
  Analytics: ['Explain the biggest change in this report and show which figures support it.', 'Check these metric definitions for inconsistent dates, units, or denominators.', 'Turn these results into a weekly brief with the three questions we should investigate next.'],
  Automation: ['Map this process into a trigger, steps, and expected output.', 'Look through this run log and identify which step needs a retry.', 'Write a test plan for this workflow, including missing inputs and duplicate events.'],
  Business: ['Group these account notes by customer need and next action.', 'Review these records and list what is missing before we can close each item.', 'Turn these updates into a handoff for the next account owner.'],
  Commerce: ['Compare these orders and identify the products driving repeat purchases.', 'Draft a customer reply about this delayed order using the timeline I share.', 'Turn these sales and return figures into a weekly store summary.'],
  Communication: ['Summarize this conversation and list the decisions that still need an owner.', 'Draft a reply that answers the customer’s questions in the order they asked them.', 'Extract the commitments from these messages and organize them by due date.'],
  Design: ['Turn this design feedback into a revision plan grouped by screen.', 'Compare these two concepts against the brief and explain the trade-offs.', 'Write acceptance criteria for the empty, loading, and error states in this design.'],
  Development: ['Turn these changes into release notes grouped by user-facing impact.', 'Use this error log to outline a debugging checklist for the maintainer.', 'Review this implementation plan and suggest test cases for its edge conditions.'],
  Files: ['Compare these two documents and summarize where their instructions differ.', 'Use this file list to propose a folder structure and consistent names.', 'Build an index of these documents with a one-line summary and owner for each.'],
  Forms: ['Turn this research brief into a survey with a mix of rating and free-text questions.', 'Review these questions for leading language and suggest clearer alternatives.', 'Group these responses by theme and include a representative answer for each.'],
  Learning: ['Turn this lesson into a practice exercise with a worked example.', 'Write five questions that check understanding of this material and include an answer key.', 'Build a study plan from this syllabus with milestones before the exam.'],
  Meetings: ['Summarize these meeting notes and list the decisions the group reached.', 'Build the next agenda around the open questions and suggest a time for each item.', 'Write a follow-up assigning each action to the owner named in the notes.'],
  Productivity: ['Turn these notes into a one-page brief with the decision we need to make.', 'Compare these drafts and flag conflicting commitments or missing details.', 'Create a checklist from this plan with an owner and due date for each step.'],
  'Task planning': ['Turn this project brief into milestones with dependencies and owners.', 'Review these tasks and flag blockers that could move the delivery date.', 'Write a status update from these notes with completed work and decisions needed.'],
  Publishing: ['Turn this outline into a first draft for the audience in the brief.', 'Edit this article for clarity and show which claims still need a source.', 'Build a publishing checklist from these editorial notes and target dates.'],
  Scheduling: ['Compare these proposed times and find a slot that works across time zones.', 'Group these calendar events by project and find two uninterrupted focus blocks.', 'Draft a rescheduling message that offers two alternatives from the availability I share.']
};

function pluginExamples(app) {
  const examples = pluginScoutExamples[app.name] || [];
  const defaults = pluginCategoryPrompts[app.group === 'Projects' ? 'Task planning' : app.group] || pluginCategoryPrompts.Productivity;
  return examples.concat(defaults.slice(examples.length));
}

// Version of the Synchronous shortcut and Scout workflow integration.
const pluginIntegrationVersion = '1.0';
const pluginPolicyLinks = {
  Google: ['https://policies.google.com/privacy','https://policies.google.com/terms'],
  Microsoft: ['https://www.microsoft.com/privacy/privacystatement','https://www.microsoft.com/servicesagreement'],
  Krayin: ['https://webkul.com/privacy-policy/','https://webkul.com/terms/'],
  Notion: ['https://www.notion.com/help/privacy','https://app.notion.com/terms'],
  Slack: ['https://slack.com/trust/privacy/privacy-policy','https://slack.com/terms-of-service/user'],
  GitHub: ['https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement','https://docs.github.com/en/site-policy/github-terms/github-terms-of-service'],
  Figma: ['https://www.figma.com/legal/privacy/','https://www.figma.com/legal/tos/'],
  Zoom: ['https://www.zoom.com/en/trust/privacy/privacy-statement/','https://www.zoom.com/en/trust/terms/'],
  Dropbox: ['https://www.dropbox.com/privacy','https://www.dropbox.com/terms'],
  Canva: ['https://www.canva.com/policies/privacy-policy/','https://www.canva.com/policies/terms-of-use/'],
  Airtable: ['https://www.airtable.com/company/privacy','https://www.airtable.com/company/terms-of-service'],
  Miro: ['https://miro.com/legal/privacy-policy/','https://miro.com/legal/terms-of-service/']
};

function pluginProfile(app) {
  const google = app.name === 'Gmail' || app.name.startsWith('Google ');
  const provider = google ? 'Google' : app.name.startsWith('Microsoft ') ? 'Microsoft' : app.name;
  const [privacy, terms] = pluginPolicyLinks[provider] || [];
  const gmail = app.name === 'Gmail';
  const krayin = app.name === 'Krayin';
  return {
    provider, website: gmail ? 'https://workspace.google.com/products/gmail/' : app.url,
    privacy, terms,
    tagline: gmail ? 'Email summaries and reply drafts' : app.description,
    appDescription: gmail ? 'Read, organize, and reply to email in your inbox.' : app.description,
    overview: gmail ? 'Use Scout to summarize email threads, draft replies, and track follow-ups from the Gmail messages you share.'
      : krayin ? 'Use Scout to review sales opportunities, draft follow-ups, and hand accounts over using the Krayin records you share.'
      : app.name === 'Notion' ? 'Connect Notion to import shared pages into Notes and databases into Sheets, then draft from those copies in Scout.'
      : 'Bring material from ' + app.name + ' into Scout and use one of the workflows above to start a draft.'
  };
}

function managePluginAccount(app) {
  const routes = {
    'Google Drive': () => browseCloudFiles('drive'), 'Microsoft OneDrive': () => browseCloudFiles('onedrive'),
    'Gmail': () => {activeMailbox='gmail';navigate('Email');},
    'Microsoft Outlook': () => {activeMailbox='outlook';navigate('Email');},
    'Google Calendar': () => {navigate('Calendar');calendarAccounts();},
    'Microsoft OneNote': () => {navigate('Notes');oneNoteDialog();},
    Notion: () => {navigate('Notes');notionDialog();}
  };
  if (!workspaceHasProviderAPI || !routes[app.name]) return;
  routes[app.name]();
}

function openPluginDetail(app) {
  briqPreferences.track(app.name);
  navigate('Plugins',null,app);
  $('plugin-detail-title')?.focus();
}

function attachScoutPlugin(app) {
  const connector = fileConnectors.get(app.name);
  const info=scoutCatalog.entry(app);
  const text = connector&&!connector.browseOnly
    ? app.name+' files are available through the connected '+connector.account+' app. Search that app for '+app.description.toLowerCase()+'.'
    : app.name+' · '+app.description+'. '+info.capability+'. Use private data only through an authorized tool or material the user supplies.';
  addAssistantAttachment(app.name,text,{plugin:true});
}

function startPluginScout(app,prompt) {
  openAssistantThread(null);
  attachScoutPlugin(app);
  const composer=$('assistant-prompt');
  composer.value=prompt;
  composer.focus();
}

function pluginLink(label, url, className) {
  const link = element('a', label, className);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function pluginDetailActions(app, added, infoHeading) {
  const actions = element('div', '', 'plugin-detail-actions');
  const library = fileConnectors.has(app.name) && workspaceHasProviderAPI;
  const mail = mailConnector(app);
  const options = [
    ['View app information', () => infoHeading.focus()]
  ];
  if (library && pluginConnection(app)?.connected) {
    options.push(['Browse files', () => openFileConnector(app)]);
  }
  if(pluginServers.isServer(app)){
    options.push([pluginConnection(app).connected?'Manage server':'Connect your server',()=>pluginServers.open(app)]);
    if(!added)options.push(['Add shortcut',()=>setPluginAdded(app,true)]);
  }else if (mail) options.push([pluginConnection(app)?.connected ? 'Open inbox' : 'Connect account', () => pluginAccountAction(app)]);
  else if (!library && (pluginConnection(app)?.connected || pluginConnection(app)?.configured)) {
    if (pluginConnection(app).connected && workspaceHasProviderAPI) {
      const label = {drive:'Browse files', onedrive:'Browse files', google:'Open calendar accounts',
        notion:'Import from Notion', onenote:'Browse OneNote pages'}[pluginAccountKeys.get(app.name)];
      if (label) options.push([label, () => managePluginAccount(app)]);
    }
    options.push([pluginConnection(app).connected?'Manage connection':'Connect account', () => pluginAccountAction(app)]);
  }
  if (added) options.push(['Try in Scout', () => startPluginScout(app,'Help me with ' + app.name + '. ')], ['Remove shortcut', () => {
    setPluginAdded(app, false);
    $('plugin-primary-action')?.focus();
  }]);
  const {trigger, panel} = libraryPopup(app.name + ' options', 'more');
  for (const [label, run] of options) {
    panel.append(button(label, () => {
      panel.hidePopover();
      run();
    }));
  }
  actions.append(trigger, panel);
  if(pluginServers.isServer(app)){
    const server=button(pluginConnection(app).connected?'Manage server':'Connect your server',()=>pluginServers.open(app),'primary');
    server.id='plugin-primary-action';
    actions.append(server);
    return actions;
  }
  if ((added && !hasPluginIntegration(app)) || pluginConnection(app)?.connected) return actions;
  const primary = button('', () => confirmPluginAdd(app), 'plugin-primary-action');
  primary.id = 'plugin-primary-action';
  primary.title = pluginTransferLabel(app) || (hasPluginIntegration(app) && !pluginConnection(app)?.configured ? 'Set up '+app.name : pluginConnection(app)?.configured ? 'Connect ' + app.name : 'Add ' + app.name + ' shortcut');
  primary.setAttribute('aria-label', primary.title);
  primary.append(outlineIcon('plus'));
  actions.append(primary);
  return actions;
}

function pluginWorkflowPreview(app) {
  const preview = element('section', '', 'plugin-use-cases');
  preview.setAttribute('aria-label', app.name + ' workflow examples');
  const list = element('div', '', 'plugin-example-list');
  for (const prompt of pluginExamples(app)) {
    const option = button('', () => startPluginScout(app,app.name + ' — ' + prompt), 'plugin-example');
    const copy = element('span', '', 'plugin-example-prompt');
    const mention = element('span', '', 'plugin-example-mention');
    mention.append(pluginIcon(app), app.name);
    copy.append(mention, ' ' + prompt);
    const arrow = element('span', '→', 'plugin-example-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    option.append(copy, arrow);
    list.append(option);
  }
  preview.append(list);
  return preview;
}

function pluginInformation(app, profile, heading) {
  const section = element('section', '', 'plugin-detail-section plugin-detail-info');
  const fields = element('dl');
  function field(label, value) {
    const entry = element('dd');
    entry.append(value);
    fields.append(element('dt', label), entry);
  }
  field('Connection',pluginStatus(app));
  field('Capabilities',pluginServers.isServer(app)?'Connect a read-only JSON endpoint and preview records':pluginTransferLabel(app) || (pluginReaders.has(app.name) ? 'View '+pluginReaders.get(app.name)[1] : fileConnectors.get(app.name)?.browseOnly ? 'Browse, search and open originals' : fileConnectors.has(app.name) ? 'Browse files, import a copy, draft in Scout' : mailConnector(app) ? 'Connect an account, read mail, reply from Briq' : app.name === 'Notion' ? 'Connect an account, import pages and databases, draft in Scout' : app.name === 'Microsoft OneNote' ? 'Connect an account, copy pages, draft in Scout' : 'Open app, draft in Scout'));
  field('Provider', profile.provider);
  field('Category', app.group);
  field('Version', pluginIntegrationVersion);
  for (const [label, url] of [
    ['Website', profile.website], ['Privacy Policy', profile.privacy], ['Terms of Service', profile.terms]
  ]) {
    const link = pluginLink('', url || profile.website, 'plugin-info-link');
    const destination = url ? label : label + ' · Visit provider website';
    link.setAttribute('aria-label', app.name + ' ' + destination);
    link.title = destination;
    link.append(outlineIcon('externalLink'));
    field(label, link);
  }
  const note = element('p', '', 'plugin-data-note');
  const connector = fileConnectors.get(app.name);
  note.append(pluginServers.isServer(app)?'Your browser contacts your server directly. It must allow browser access from '+location.origin+'. Only the endpoint and authentication method are saved with the last check time.':app.name==='Framer' ? 'Read CMS collection names with a project API key or import a CSV export.' : pluginImports.has(app.name) ? pluginImports.get(app.name)[1]
    : app.name==='Loom' ? 'Watch a shared recording in Briq. Loom controls access to the video.'
    : pluginReaders.has(app.name)
    ? 'Briq reads '+pluginReaders.get(app.name)[1]+' when you open this connection. It does not change them.'
    : connector?.browseOnly
    ? app.name+' uses your '+(connector.account==='drive'?'Google Drive':'OneDrive')+' connection. Search and browse files in Briq, then open the original in '+app.name+'.'
    : connector
    ? app.name+' uses your '+(connector.account==='drive'?'Google Drive':'OneDrive')+' connection. You can browse files and import an editable copy. Workflow examples open as drafts in Scout, and you choose what to send.'
    : mailConnector(app)
    ? app.name+' reads the mailbox you connect. Briq lists those messages, and replies are sent from the account you choose.'
    : app.name === 'Notion'
    ? 'Notion uses the pages and databases you share with the connection. Notes can import a page copy, Sheets can import a database copy, and workflow examples open as drafts in Scout.'
    : 'Adding ' + app.name + ' saves a shortcut in your workspace. Workflow examples open as editable drafts in Scout. You choose what to share before sending a message.');
  if (profile.terms && profile.privacy) {
    note.append(' For details about using ' + app.name + ', see the provider’s ',
      pluginLink('terms of service', profile.terms), ' and ', pluginLink('privacy policy', profile.privacy), '.');
  } else {
    note.append(' You can find details about the service on the ', pluginLink('provider’s website', profile.website), '.');
  }
  section.append(heading, fields, note);
  return section;
}

function renderPluginDetail(app) {
  const detail = $('plugin-detail');
  const profile = pluginProfile(app);
  const infoHeading = element('h2', 'Information');
  infoHeading.tabIndex = -1;
  const back = button('‹ All plugins', () => {
    if (!workspaceNavigation.backToList('Plugins')) navigate('Plugins');
    $('plugin-search-toggle').focus({preventScroll:true});
  }, 'plugin-detail-back');
  const intro = element('div', '', 'plugin-detail-intro');
  const identity = element('div', '', 'plugin-detail-identity');
  const titleBlock = element('div', '', 'plugin-identity');
  const title = element('h1', app.name);
  title.id = 'plugin-detail-title';
  title.tabIndex = -1;
  titleBlock.append(title, element('p', profile.tagline),element('small',pluginStatus(app),'plugin-state'));
  identity.append(pluginIcon(app), titleBlock);
  intro.append(identity, pluginDetailActions(app, addedPlugins.has(app.name), infoHeading));

  const apps = element('section', '', 'plugin-detail-section');
  const appsHeading = element('h2', 'Apps');
  appsHeading.append(element('span', '1', 'plugin-app-count'));
  const row = element('div', '', 'plugin-detail-app');
  const description = element('div', '', 'plugin-identity');
  description.append(element('strong', app.name), element('span', profile.appDescription));
  const launch = pluginLink('', app.url, 'plugin-launch');
  launch.title = 'Open ' + app.name;
  launch.setAttribute('aria-label', launch.title);
  launch.append(outlineIcon('externalLink'));
  row.append(pluginIcon(app), description, launch);
  apps.append(appsHeading, row);
  detail.replaceChildren(back, intro, pluginWorkflowPreview(app), element('p', profile.overview, 'plugin-overview'),
    apps, pluginInformation(app, profile, infoHeading));
}

function pluginCategoryLabel(category) {
  return category==='All apps'?'All plugins':category==='Added'?'Added shortcuts':category;
}

function pluginToolbarMenu(label, icon, align) {
  const menu=libraryPopup(label, icon, align);
  menu.trigger.classList.add('page-create');
  menu.trigger.append(element('span',label),outlineIcon('chevronDown'));
  return menu;
}

function pluginAddMenu() {
  const {trigger,panel}=pluginToolbarMenu('Add plugin','plus','end');
  const search=element('input');
  search.type='search';
  search.placeholder=search.ariaLabel='Find a plugin';
  search.autofocus=true;
  const choices=element('div','','plugin-add-choices');
  function update() {
    const query=search.value.trim().toLowerCase();
    choices.replaceChildren();
    for(const app of pluginApps) {
      if(!app.name.toLowerCase().includes(query) || (addedPlugins.has(app.name) && !pluginServers.isServer(app)) || pluginConnection(app)?.connected)continue;
      const item=button(app.name,()=>{
        panel.hidePopover();
        confirmPluginAdd(app);
      });
      item.prepend(pluginIcon(app));
      item.title=pluginServers.isServer(app)?'Connect your server':pluginTransferLabel(app) || (hasPluginIntegration(app)?'Account integration':'Workspace shortcut');
      choices.append(item);
    }
    if(!choices.childElementCount)choices.append(element('p','No matching plugins available.'));
  }
  search.oninput=update;
  panel.addEventListener('beforetoggle',event=>{
    if(event.newState==='open'){
      search.value='';
      update();
    }
  });
  panel.append(search,choices);
  return [trigger,panel];
}

function renderPluginCatalog() {
  const catalog=$('plugin-catalog');
  const toolbar=catalog.querySelector('.catalog-toolbar');
  if (!toolbar.querySelector('.toolbar-more')) {
    const [trigger,popup]=toolbarMore('More plugin actions',[
      ['Settings',()=>openWorkspaceSettings('plugins')],
      ['Export added apps',()=>chartExportCsv('Added apps',[['App','Category'],...pluginApps.filter(app=>addedPlugins.has(app.name)).map(app=>[app.name,app.group])])]
    ]);
    const scope=pluginToolbarMenu('All plugins','plug','start');
    scope.trigger.classList.add('plugin-scope');
    for(const category of ['All apps','Integrations','Self-hosted','Connected','Added']){
      const item=button(pluginCategoryLabel(category),()=>{
        scope.panel.hidePopover();
        pluginCategory=category;
        $('plugin-search').value='';
        renderPluginCatalog();
      });
      item.dataset.pluginScope=category;
      scope.panel.append(item);
    }
    const layout=button('',()=>{
      $('plugin-results').classList.toggle('plugin-list');
      syncLayout();
    },'library-button');
    function syncLayout(){
      const list=$('plugin-results').classList.contains('plugin-list');
      layout.title=layout.ariaLabel=list?'Grid view':'List view';
      layout.replaceChildren(outlineIcon(list?'libraryGrid':'libraryList'));
    }
    syncLayout();
    const filter=libraryPopup('Filter plugins','filter');
    const filters=element('div','','directory-filters');
    for(const [name,options] of [['Category',['All apps','Integrations','Self-hosted','Connected','Added',...Object.keys(pluginGroups)]],['Sort',['By category','Name A–Z','Name Z–A']]]){
      const control=field(name,'select','',filters);
      for(const option of options)control.add(new Option(pluginCategoryLabel(option),option));
      control.onchange=()=>{
        if(name==='Category')pluginCategory=control.value;
        else pluginSort=control.value;
        renderPluginCatalog();
      };
    }
    filter.panel.append(filters);
    toolbar.prepend(scope.trigger,scope.panel,...pluginAddMenu());
    toolbar.append(filter.trigger,filter.panel,layout,trigger,popup);
  }
  toolbar.querySelector('[aria-label="Category"]').value=pluginCategory;
  toolbar.querySelector('[aria-label="Sort"]').value=pluginSort;
  const scope=toolbar.querySelector('.plugin-scope');
  scope.querySelector('span').textContent=scope.ariaLabel=scope.title=pluginCategoryLabel(pluginCategory);
  for(const item of toolbar.querySelectorAll('[data-plugin-scope]')){
    item.setAttribute('aria-pressed',String(item.dataset.pluginScope===pluginCategory));
  }
  catalog.dispatchEvent(new CustomEvent('plugin-category-change',{detail:pluginCategory}));
  const results = $('plugin-results');
  const query = $('plugin-search').value.trim().toLowerCase();
  const key = JSON.stringify([query, pluginCategory, pluginSort]);
  if (key !== pluginResultsKey) {
    pluginResultsKey = key;
    pluginPageLimit = pluginPageSize;
  }
  const matches = pluginApps.filter(app => {
    if(!(app.name+' '+app.group+' '+app.description).toLowerCase().includes(query))return false;
    switch(pluginCategory){
      case 'All apps': return true;
      case 'Integrations': return hasPluginIntegration(app);
      case 'Self-hosted': return pluginServers.isServer(app);
      case 'Added': return addedPlugins.has(app.name);
      case 'Connected': return pluginConnection(app)?.connected;
      default: return pluginCategory===app.group;
    }
  });
  const grouped = pluginSort === 'By category';
  if (!grouped) {
    const order = pluginSort === 'Name Z–A' ? -1 : 1;
    matches.sort((a, b) => order * a.name.localeCompare(b.name));
  }
  const showDirectory = grouped && !query && ['All apps','Self-hosted'].includes(pluginCategory);
  const visible = showDirectory ? matches : matches.slice(0, pluginPageLimit);
  const providers=showDirectory ? visible.filter(app=>{
    const account=pluginConnection(app);
    return account?.connected || (account?.configured && !account.credential && !account.server);
  }) : [];
  const providerSet=new Set(providers);
  const sections = grouped ? [
    ...(providers.length ? [['Connections',providers]] : []),
    ...Object.keys(pluginGroups).map(group => [group, visible.filter(app => app.group === group && !providerSet.has(app))])
  ] : [['', visible]];
  results.replaceChildren();
  for (const [group, apps] of sections) {
    if (!apps.length) continue;
    const section = element('section', '', 'plugin-section');
    const grid = element('div', '', 'plugin-grid');
    if (group) {
      const heading=element('h2');
      if (showDirectory && group!=='Connections') {
        const category=button(group,()=>{
          pluginCategory=group;
          renderPluginCatalog();
          results.querySelector('.plugin-entry').focus();
        },'plugin-category-link');
        const arrow = outlineIcon('next');
        arrow.setAttribute('aria-hidden', 'true');
        category.append(arrow);
        heading.append(category);
      } else heading.textContent=group;
      section.append(heading);
    }
    section.append(grid);
    for (const app of apps) {
      const row = element('div','','plugin-row');
      const showDetails = () => openPluginDetail(app);
      const entry = button('', showDetails, 'plugin-entry');
      const identity=pluginIdentity(app);
      entry.append(pluginIcon(app),identity);
      const account=pluginConnection(app), connected=account?.connected, connectable=account?.configured;
      const isAdded=addedPlugins.has(app.name);
      const integration=hasPluginIntegration(app);
      const label=account?.server?(connected?'Manage server for ':isAdded?'Manage shortcut for ':'Connect server for ')+app.name:pluginTransferLabel(app) || (connected?'Manage connection for ':isAdded?'Manage shortcut for ':connectable?'Connect ':integration?'Set up ':'Add shortcut for ')+app.name;
      if (connected || isAdded) {
        const {trigger, panel} = libraryPopup(label, 'more');
        trigger.classList.add('plugin-row-action');
        panel.append(button('View app details', showDetails));
        if(account?.server)panel.append(button(connected?'Manage server':'Connect your server',()=>{
          panel.hidePopover();
          pluginServers.open(app);
        }));
        if (integration) panel.append(button(pluginTransferLabel(app) || (connected ? 'Manage connection' : 'Connect account'), () => {
          panel.hidePopover();
          if(pluginTransferLabel(app))confirmPluginAdd(app);else pluginAccountAction(app);
        }));
        if (isAdded) panel.append(button('Remove shortcut', () => setPluginAdded(app, false)));
        row.append(entry, trigger, panel);
        grid.append(row);
        continue;
      }
      const action = button('', () => confirmPluginAdd(app), 'icon-button plugin-row-action');
      action.ariaLabel=action.title=label;
      action.append(outlineIcon(account?.server?'plug':'plus'));
      row.append(entry,action);
      grid.append(row);
    }
    results.append(section);
  }
  if(!results.children.length && !query && pluginCategory==='Added')results.append(emptyPanel('plug','No plugins yet','Browse plugins to connect your tools.'));
  else if (!results.children.length) results.append(element('p', !query && pluginCategory==='Connected' ? 'No connected accounts.' : 'No apps match your search.', 'catalog-empty'));
  if (!showDirectory && visible.length < matches.length) {
    const next = button('Show more apps (' + visible.length + ' of ' + matches.length + ')', () => {
      pluginPageLimit += pluginPageSize;
      renderPluginCatalog();
      results.querySelectorAll('.plugin-entry')[visible.length]?.focus();
    });
    results.append(next);
  }
}

document.getElementById('plugin-search').addEventListener('input', renderPluginCatalog);

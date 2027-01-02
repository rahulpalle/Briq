
const types = {
  Space: ['space', 'Space'], Chat: ['composeChat', 'Chats'],
  Doc: ['doc', 'Docs'], Slide: ['slide', 'Slides'], Sheet: ['sheet', 'Sheets'], Chart: ['chart', 'Charts'],
  Note: ['note', 'Notes'], PDF: ['doc', 'PDFs'], Database: ['sheet', 'Databases'], Snippet: ['note','Snippets'],
  Form: ['form', 'Forms'], Drawing: ['drawing', 'Drawings'], Folder: ['folder', 'Folders']
};
const connectors = { Drafts: 'draft', Scheduled: 'calendar', Meetings: 'video', Email: 'mail', Calendar: 'calendar' };
const isContainer = file => ['Folder', 'Space'].includes(file.type);
const fileTypes = Object.keys(types).filter(type => !['Folder', 'Space'].includes(type));
const providerViews = ['Email', 'Calendar', 'Meetings'];
const seedTime=Number(window.betaAccount?.values['synchronous.created']) || Date.now();
const seeds = [
  ['Weekly Review', 'Folder'], ['Operations', 'Folder'], ['Team Resources', 'Folder'],
  ['Weekly metrics', 'Sheet', [['Metric', 'Last week', 'This week'], ['Revenue', '42800', '45100'], ['Orders', '320', '349'], ['Refunds', '11', '8']]],
  ['Weekly review', 'Slide', [['Weekly review', 'Team discussion']]],
  ['Operating plan', 'Doc', 'List objectives, owners, and milestones for this quarter.'],
  ['Team sync notes', 'Note', 'Decisions\n\nAction items\n'],
  ['Workflow map', 'Drawing', '']
].map(([name, type, content], index) => ({
  id: 'sample-' + index, name, type, content, parent: index === 3 ? 'sample-0' : null,
  updated: seedTime - index * 3600000, starred: index === 3
}));

const $ = id => document.getElementById(id);
// Older workspaces used a separate container type for folders with a task board.
function folderRecords(records) {
  return records.some(record=>record.type==='Project') ? records.map(record=>
    record.type==='Project'?{...record,type:'Folder'}:record) : records;
}
let files=[];
function loadWorkspaceFiles(){
  const stored=JSON.parse(workspaceStorage.getItem('synchronous.files') ?? 'null');
  files=folderRecords(stored ?? seeds);
  if (!stored || stored!==files) {
    try { workspaceStorage.setItem('synchronous.files',JSON.stringify(files)); } catch {}
  }
}
if(!workspaceStorage.filesReady)loadWorkspaceFiles();
let view = 'Home';
let folder = null;
const librarySorts = [
  ['newest', 'Newest first'], ['oldest', 'Oldest first'],
  ['az', 'Name A–Z'], ['za', 'Name Z–A']
];
const libraryCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function libraryDefaults() {
  return { search: '', starred: false, days: '', type: '', label: '', tag:'', sort: 'newest' };
}
let library = libraryDefaults();
function libraryView() {
  if (library.layout) return library.layout;
  const saved = workspaceStorage.getItem('synchronous.libraryView.' + view);
  const fallback=workspacePreference('defaultFileView');
  return saved === 'grid' || saved === 'list' ? saved : ['grid','list'].includes(fallback) ? fallback : view === 'Notes' ? 'grid' : 'list';
}
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}
// Only fixed SVG primitives are used here. Keep user content out of the artwork.
let emptyArtId=0;
function emptyArt(key){
  // A page and a popover can each have an illustration at the same time.
  const k=++emptyArtId;
  const face='url(#emptyFace'+k+')', ink='var(--empty-accentGray)';
  const r=(x,y,w,h,b)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+b+'"/>';
  const c=(x,y,b)=>'<circle cx="'+x+'" cy="'+y+'" r="'+b+'"/>';
  const path=d=>'<path d="'+d+'"/>';
  const mark=shape=>'<g fill="'+ink+'">'+shape+'</g>';
  const line=(d,w=1.25)=>'<path d="'+d+'" fill="none" stroke="'+ink+'" stroke-width="'+w+'"/>';
  const icons={
    mail:r(1,4,22,16,5)+line('M4 8L10 12Q12 13.4 14 12L20 8'),
    message:path(previewIconShapes.message[0][1].d)+mark(c(8,12,1)+c(12,12,1)+c(16,12,1)),
    bell:line('M10 21Q12 22 14 21',1.6)+path('M5 9a7 7 0 0 1 14 0c0 5 2 5 2 7q0 2-3 2H6q-3 0-3-2c0-2 2-2 2-7'),
    video:r(1,5,15,14,4)+path('M17.3 10Q17.3 9 18 8.5L21 6.7Q23 5.5 23 8V16Q23 18.5 21 17.3L18 15.5Q17.3 15 17.3 14Z'),
    form:r(2.5,2,19,20,5)+line('M6 8l1.5 1.5L10 6.5M13 8h5M6 15l1.5 1.5L10 13.5M13 15h5'),
    folder:path('M1 8Q1 3 6 3H8Q10 3 11 4.5L12 5.5Q12.5 6 14 6H18Q23 6 23 11V16Q23 21 18 21H6Q1 21 1 16Z')+line('M4 10H20'),
    home:path('M2.5 11Q2.5 9 4 7.8L9.4 3.2Q12 1 14.6 3.2L20 7.8Q21.5 9 21.5 11V17Q21.5 21.5 17 21.5H15V16A3 3 0 0 0 9 16V21.5H7Q2.5 21.5 2.5 17Z'),
    code:'<g fill="none" stroke="'+face+'" stroke-width="2.8">'+path('M6 7L2.7 10.6Q1.3 12 2.7 13.4L6 17M18 7L21.3 10.6Q22.7 12 21.3 13.4L18 17M14 4L10 20')+'</g>',
    building:'<g fill="var(--empty-rear)">'+r(11,7.5,11.5,14.5,3)+'</g>'+mark([11.5,15.2,18.9].map(y=>r(17.25,y-.7,2.4,1.4,.7)).join(''))+r(1.5,2,13.5,20,3.1)+mark([6.5,10.3,14.1].map(y=>r(4.6,y-.8,2.4,1.6,.7)+r(9.5,y-.8,2.4,1.6,.7)).join('')+r(6.55,17.4,3.4,4.6,1)),
    people:'<g fill="var(--empty-rear)">'+c(17,8.5,3.65)+r(11,13.5,12.5,7,3.5)+'</g>'+c(8.6,7.6,4.6)+path('M.8 18.8C.8 12.2 16.4 12.2 16.4 18.8Q16.4 21 14 21H3.2Q.8 21 .8 18.8Z'),
    plug:r(8,2,2,8,1)+r(14,2,2,8,1)+r(11,15,2,7,1)+path('M5 10Q5 8 7 8H17Q19 8 19 10V12A7 7 0 0 1 5 12Z'),
    skill:path('M2 8Q0 9 2 10L10 13.5Q12 14.5 14 13.5L22 10Q24 9 22 8L14 4.5Q12 3.5 10 4.5ZM5 13L10 15Q12 16 14 15L19 13V16Q19 20 12 20T5 16Z')+line('M22 10V15'),
    simulation:path('M9 3H15V9L20 17Q22.5 22 17 22H7Q1.5 22 4 17L9 9Z')+r(7.5,2,9,2.4,1.2)+line('M8 14Q10 13 12 14T16 14'),
    agents:r(2,6,20,15,5)+r(11,2,2,6,1)+line('M8.5 12V15M15.5 12V15',2),
    trash:r(4.5,7.5,15,14.5,4)+r(2.5,4,19,2.3,1.15)+r(9,2,6,3,1.5)+line('M10 11V18M14 11V18'),
    draft:r(2,3,18,19,4.5)+mark(path(previewIconShapes.draft[1][1].d))
  };
  const template=document.createElement('template');
  template.innerHTML=`<svg class="briq-empty-art" viewBox="-3 -3 30 30" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round">
    <defs>
      <linearGradient id="emptyFace${k}" x2="0" y2="1">
        <stop stop-color="var(--empty-top)"/><stop offset="1" stop-color="var(--empty-bottom)"/>
      </linearGradient>
      <g id="emptyPiece${k}" fill="${face}">${icons[key]}</g>
      <mask maskUnits="userSpaceOnUse" x="-3" y="-3" width="30" height="30" id="emptyDepth${k}" style="mask-type:alpha">
        <use href="#emptyPiece${k}" y=".35"/><use href="#emptyPiece${k}" y=".7"/>
      </mask>
    </defs>
    <rect x="-3" y="-3" width="30" height="30" fill="var(--empty-side)" mask="url(#emptyDepth${k})"/>
    <use href="#emptyPiece${k}"/>
  </svg>`;
  return template.content.firstElementChild;
}

function emptyPanel(icon,title,help){
  const panel=element('span','','briq-empty-panel');
  panel.append(emptyArt(icon),element('strong',title),element('span',help));
  return panel;
}

function button(value, click, className) {
  const node = element('button', value, className);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}
// Apply only changed records so a save in one tab preserves unrelated edits in another.
function mergeChangedRecords(previous, next, latest) {
  const old = new Map(previous.map(item => [item.id,item]));
  const updated = new Map(next.map(item => [item.id,item]));
  const current = new Map(latest.map(item => [item.id,item]));
  for (const id of new Set([...old.keys(),...updated.keys()])) {
    if (old.get(id) === updated.get(id)) continue;
    if (JSON.stringify(old.get(id)) !== JSON.stringify(current.get(id))) {
      throw Error('This item changed in another tab. Reopen the latest version before saving.');
    }
    if (updated.has(id)) current.set(id,updated.get(id));
    else current.delete(id);
  }
  return [...current.values()];
}
function persistRecords(key, previous, next, {onQuota}={}) {
  try {
    const stored = JSON.parse(workspaceStorage.getItem(key) ?? 'null') ?? previous;
    const latest = key==='synchronous.files' ? folderRecords(stored) : stored;
    const merged = mergeChangedRecords(previous,next,latest);
    workspaceStorage.setItem(key,JSON.stringify(merged));
    return merged;
  } catch (error) {
    if(isStorageQuota(error) && onQuota)return onQuota();
    workspaceAlert(isStorageQuota(error) ? fileStorageWarning : error.message || 'The workspace could not save this change.');
    return null;
  }
}
function save(next, {background=false,sharedRefresh=false,userInitiated=!background}={}) {
  const merged = persistRecords('synchronous.files',files,folderRecords(next));
  if (!merged) return false;
  const previous=files;
  files = merged;
  if(previous.length>merged.length){
    const remaining=new Set(merged.map(f=>f.id));
    for(const file of previous)if(file.assistantChat && !remaining.has(file.id))scoutAttachmentViews.forget(file.id);
  }
  if(typeof briqPreferences!=='undefined')queueMicrotask(()=>briqPreferences.updateTaskActivity());
  if(!sharedRefresh){
    const previousById=new Map(previous.map(file=>[file.id,file]));
    const changed=next.filter(file=>{
      const old=previousById.get(file.id);
      return !old || old.updated!==file.updated || Boolean(old.trash)!==Boolean(file.trash);
    });
    const saved=changed.filter(file=>!file.trash).length;
    if(saved) recordHomeActivity(saved);
    if(changed.length) recordWorkspaceChanges(changed,previousById,userInitiated);

  }
  for(const id of sharedEditingSessions.keys()){
    const changed=merged.find(f=>f.id===id && !f.trash);
    if(changed && !sharedRefresh)trackSharedEdit(previous.find(f=>f.id===id),changed);
  }
  if(window.synchronousStaticPreview){
    const reports=new Map(merged.filter(f=>f.type==='Chart' && !f.trash).map(f=>[f.id,f]));
    for(const old of previous){
      if(old.type!=='Chart' || old.trash)continue;
      const source=reports.get(old.id)?.content?.source;
      if(!old.content?.source?.url || sameReportFeed(source,old.content.source))continue;
      const schedule=reportCloudSchedule(old.id);
      if(schedule && !sameReportFeed(schedule,source)){
        forgetReportSchedule(old.id);void stopSheetSchedule(schedule.id).catch(()=>{});
      }
    }
    const liveIds=new Set(merged.map(f=>f.id));
    for(const old of previous)if(old.sheetQuery?.cloudId && !liveIds.has(old.id))stopSheetSchedule(old.sheetQuery.cloudId).catch(()=>{});
  }
  if(!background)render();
  if (activeEditor || !$('assistant-panel').inert) workspaceNavigation.changed();
  return true;
}

/* Local preview icons: Lucide, ISC. */
const previewIconShapes={"home":[["path",{"d":"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"}],["path",{"d":"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"}]],"folder":[["path",{"d":"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"}],["path",{"d":"M2 10h20"}]],"mail":[["path",{"d":"m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"}],["rect",{"x":"2","y":"4","width":"20","height":"16","rx":"2"}]],"message":[["path",{"d":"M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"}]],"calendar":[["path",{"d":"M8 2v4"}],["path",{"d":"M16 2v4"}],["rect",{"width":"18","height":"18","x":"3","y":"4","rx":"2"}],["path",{"d":"M3 10h18"}],["path",{"d":"M8 14h.01"}],["path",{"d":"M12 14h.01"}],["path",{"d":"M16 14h.01"}],["path",{"d":"M8 18h.01"}],["path",{"d":"M12 18h.01"}],["path",{"d":"M16 18h.01"}]],"video":[["path",{"d":"m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"}],["rect",{"x":"2","y":"6","width":"14","height":"12","rx":"2"}]],"more":[["circle",{"cx":"12","cy":"12","r":"1"}],["circle",{"cx":"19","cy":"12","r":"1"}],["circle",{"cx":"5","cy":"12","r":"1"}]],"find":[["path",{"d":"m21 21-4.34-4.34"}],["circle",{"cx":"11","cy":"11","r":"8"}]],"sidebar":[["rect",{"x":"2.5","y":"4","width":"19","height":"16","rx":"4.5"}],["path",{"d":"M8.5 4.5v15"}]],"plus":[["path",{"d":"M5 12h14"}],["path",{"d":"M12 5v14"}]],"trash":[["path",{"d":"M10 11v6"}],["path",{"d":"M14 11v6"}],["path",{"d":"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"}],["path",{"d":"M3 6h18"}],["path",{"d":"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"}]],"plug":[["path",{"d":"M12 22v-5"}],["path",{"d":"M15 8V2"}],["path",{"d":"M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z"}],["path",{"d":"M9 8V2"}]],"activity":[["path",{"d":"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"}]],"chart":[["path",{"d":"M5 21v-6"}],["path",{"d":"M12 21V3"}],["path",{"d":"M19 21V9"}]],"doc":[["path",{"d":"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"}],["path",{"d":"M14 2v5a1 1 0 0 0 1 1h5"}],["path",{"d":"M10 9H8"}],["path",{"d":"M16 13H8"}],["path",{"d":"M16 17H8"}]],"slide":[["path",{"d":"M2 3h20"}],["path",{"d":"M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"}],["path",{"d":"m7 21 5-5 5 5"}]],"sheet":[["rect",{"width":"18","height":"18","x":"3","y":"3","rx":"2","ry":"2"}],["line",{"x1":"3","x2":"21","y1":"9","y2":"9"}],["line",{"x1":"3","x2":"21","y1":"15","y2":"15"}],["line",{"x1":"9","x2":"9","y1":"9","y2":"21"}],["line",{"x1":"15","x2":"15","y1":"9","y2":"21"}]],"note":[["path",{"d":"M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z"}],["path",{"d":"M15 3v5a1 1 0 0 0 1 1h5"}]],"form":[["path",{"d":"M13 5h8"}],["path",{"d":"M13 12h8"}],["path",{"d":"M13 19h8"}],["path",{"d":"m3 17 2 2 4-4"}],["path",{"d":"m3 7 2 2 4-4"}]],"drawing":[["path",{"d":"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"}],["path",{"d":"m15 5 4 4"}]],"project":[["path",{"d":"M12 12h.01"}],["path",{"d":"M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"}],["path",{"d":"M22 13a18.15 18.15 0 0 1-20 0"}],["rect",{"width":"20","height":"14","x":"2","y":"6","rx":"2"}]],"link":[["path",{"d":"M9 17H7A5 5 0 0 1 7 7h2"}],["path",{"d":"M15 7h2a5 5 0 1 1 0 10h-2"}],["line",{"x1":"8","x2":"16","y1":"12","y2":"12"}]],"recent":[["path",{"d":"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"}],["path",{"d":"M3 3v5h5"}],["path",{"d":"M12 7v5l4 2"}]],"star":[["path",{"d":"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"}]],"draft":[["path",{"d":"M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"}],["path",{"d":"M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"}]],"storage":[["path",{"d":"M10 16h.01"}],["path",{"d":"M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"}],["path",{"d":"M21.946 12.013H2.054"}],["path",{"d":"M6 16h.01"}]],"usage":[["path",{"d":"m12 14 4-4"}],["path",{"d":"M3.34 19a10 10 0 1 1 17.32 0"}]],"user":[["circle",{"cx":"12","cy":"8","r":"5"}],["path",{"d":"M20 21a8 8 0 0 0-16 0"}]]};
const filledTabPaths = {
  globe:'M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 1 0 0-21ZM3.7 11h3a18 18 0 0 1 1.6-6.4A8.5 8.5 0 0 0 3.7 11Zm0 2a8.5 8.5 0 0 0 4.6 6.4A18 18 0 0 1 6.7 13Zm5 0c.3 4 1.8 7.2 3.3 7.2s3-3.2 3.3-7.2Zm6.6-2c-.3-4-1.8-7.2-3.3-7.2S9 7 8.7 11Zm2 0h3a8.5 8.5 0 0 0-4.6-6.4 18 18 0 0 1 1.6 6.4Zm0 2a18 18 0 0 1-1.6 6.4 8.5 8.5 0 0 0 4.6-6.4Z',
  mail:'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 3v2l8 5 8-5V7l-8 5Z',
  home:'M12 2.33Q12.9 2.33 13.6 2.92L20 8.25Q21 9.08 21 10.4V18.8A2.2 2.2 0 0 1 18.8 21H14.5V15.9A2.5 2.5 0 0 0 9.5 15.9V21H5.2A2.2 2.2 0 0 1 3 18.8V10.4Q3 9.08 4 8.25L10.4 2.92Q11.1 2.33 12 2.33Z',
  folder:'M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
  message:'M12 2a10 10 0 0 0-8.7 15L2 22l5-1.3A10 10 0 1 0 12 2Z',
  calendar:'M7 2h2v3h6V2h2v3h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2Zm-2 8v2h14v-2Zm3 5v3h3v-3Zm5 0v3h3v-3Z',
  video:'M4 5h11a2 2 0 0 1 2 2v3l5-4v12l-5-4v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  doc:'M5 2h9l5 5v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm2 9v2h8v-2Zm0 5v2h8v-2Z',
  sheet:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm1 5v2h14V8Zm0 5v2h14v-2Zm0 5v1h14v-1Z',
  slide:'M2 3h20v13h-9v2l4 4h-3l-2-2-2 2H7l4-4v-2H2Zm8 3v7l6-3.5Z',
  space:'M3 3h8v8H3Zm10 0h8v8h-8ZM3 13h8v8H3Zm10 0h8v8h-8Z',
  chart:'M3 13h4v8H3Zm7-5h4v13h-4Zm7-5h4v18h-4Z',
  form:'M4 2h16v20H4Zm2 5 2 2 3-4-1-1-2 3-1-1Zm7 0v2h5V7Zm-7 7 2 2 3-4-1-1-2 3-1-1Zm7 0v2h5v-2Z',
  drawing:'m2 17-1 6 6-1L22 7l-5-5Zm13-13 5 5-1.5 1.5-5-5Z',
  trash:'M8 3h8v2h5v2H3V5h5ZM5 9h14l-1 12H6Zm3 2v7h2v-7Zm6 0v7h2v-7Z',
  more:'M6 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0Zm8 0a2 2 0 1 0-4 0 2 2 0 1 0 4 0Zm8 0a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  plug:'M7 2h2v5h6V2h2v5h2v4a6 6 0 0 1-6 6v5h-2v-5a6 6 0 0 1-6-6V7h2Z',
};
filledTabPaths.note=filledTabPaths.pdf=filledTabPaths.doc;
filledTabPaths.chat=filledTabPaths.message;

// Filled app identities are shared by tabs, cards, menus and notifications.
const appGlyphColors={calendar:'#f5a342',mail:'#68b4fa',message:'#65c993',video:'#ef91b8',form:'#b897ed'};
const twoToneIcons={
  doc:`<path d="M6 2h8l5.5 5.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" fill="#4782ed"/>
          <path d="M14 2v4.3a1.2 1.2 0 0 0 1.2 1.2h4.3Z" fill="#bddcff"/>
          <path d="M8 11.5h7m-7 3.2h7m-7 3.2h4" stroke="#bddcff" stroke-width="1.4" stroke-linecap="round"/>`,
  note:`<path d="M5 2.5h14a2.5 2.5 0 0 1 2.5 2.5v10.3l-6.2 6.2H5A2.5 2.5 0 0 1 2.5 19V5A2.5 2.5 0 0 1 5 2.5Z" fill="#ffda67"/>
          <path d="M15.3 21.5v-4.2a2 2 0 0 1 2-2h4.2Z" fill="#b88019"/>
          <path d="M7 8h10m-10 4h7" stroke="#b88019" stroke-width="1.5" stroke-linecap="round"/>`,
  folder:`<path d="M2 6a2.5 2.5 0 0 1 2.5-2.5h4.8l2.4 2.4h7.8A2.5 2.5 0 0 1 22 8.4v8.7H2Z" fill="#ed9022"/>
          <path d="M2 9h20l-.8 9.1a2.5 2.5 0 0 1-2.5 2.2H5.2a2.5 2.5 0 0 1-2.5-2.2Z" fill="#ffd061"/>`,
  deadline:`<path fill="#ff857c" d="M4 4Q9 1 13 3.6T21 3V14Q17 16.5 12 14T4 15Z"/>
          <rect x="3" y="2" width="2.3" height="20" rx="1.15" fill="#ffb1a9"/>`,
  calendar:`<rect x="3" y="4" width="18" height="17" rx="3" fill="#ffca67"/><path fill="#dc791c" d="M3 10V7q0-3 3-3h1V2h2v2h6V2h2v2h1q3 0 3 3v3ZM7 13h4v4H7zm6 0h4v4h-4z"/>`,
  video:`<rect x="2" y="5" width="14" height="14" rx="2" fill="#f49abf"/><path fill="#cc517e" d="M16 10l6-4v12l-6-4Z"/>`,
  plug:`<path fill="#9662d8" d="M7 2h2.5v6H7zm7.5 0H17v6h-2.5zM11 17h2v5h-2z"/><path fill="#caafff" d="M4 7h16v2H18v4a6 6 0 0 1-12 0V9H4Z"/>`,
};
const appArtwork=new Set([...Object.keys(twoToneIcons),'sheet','slide','scheduled','draft','activity']);
function workspaceTabIcon(type,glyph=types[type]?.[0] || 'globe'){
  const artwork=appArtwork.has(glyph) && !['PDF','Snippet','Database','Space'].includes(type);
  const icon=artwork ? workspaceAppIcon(glyph) : outlineIcon(glyph);
  if(artwork){
    icon.classList.add('outline-icon');
    icon.style.stroke='none';
  }else if(filledTabPaths[glyph]){
    const path=document.createElementNS(icon.namespaceURI,'path');
    path.setAttribute('d',filledTabPaths[glyph]);
    path.setAttribute('fill-rule','evenodd');
    path.setAttribute('fill','currentColor');
    path.setAttribute('stroke','none');
    icon.replaceChildren(path);
    if(appGlyphColors[glyph] && type!=='Status')icon.style.color=appGlyphColors[glyph];
  }else if(glyph!=='scout' && glyph!=='composeChat'){
    icon.setAttribute('stroke-width','2.6');
  }
  icon.classList.add('workspace-tab-icon');
  icon.dataset.type=type;
  icon.dataset.glyph=glyph;
  return icon;
}

// Inset the hollow center so selecting Home leaves the exterior unchanged.
const homeInset='M12 3.83Q12.36 3.83 12.64 4.07L19.04 9.4Q19.5 9.78 19.5 10.4V18.8A.7.7 0 0 1 18.8 19.5H16V15.9A4 4 0 0 0 8 15.9V19.5H5.2A.7.7 0 0 1 4.5 18.8V10.4Q4.5 9.78 4.96 9.4L11.36 4.07Q11.64 3.83 12 3.83Z';
function labelWorkspaceTab(tab,type,glyph){
  if(type==='Chat')glyph='composeChat';
  const title=tab.textContent;
  const icon=workspaceTabIcon(type,glyph);
  if(glyph==='home'){
    const solid=document.createElementNS(icon.namespaceURI,'path');
    solid.classList.add('tab-selected-glyph');
    solid.setAttribute('fill-rule','evenodd');
    solid.setAttribute('d',filledTabPaths.home);
    icon.replaceChildren(...outlineIcon(glyph).children,solid);
  }
  tab.replaceChildren(icon,element('span',title,'workspace-tab-label'));
  tab.title=title;
  const close=tab.parentElement?.querySelector(':scope > .assistant-tab-close');
  if(close)close.setAttribute('aria-label','Close tab: '+title);
}
function outlineIcon(name) {
  const compose=name==='composeChat';
  if(compose)name='draft';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('class', 'outline-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if(name==='home'){
    path.setAttribute('d',filledTabPaths.home+' '+homeInset);
    path.setAttribute('fill-rule','evenodd');
    path.setAttribute('fill','currentColor');
    path.setAttribute('stroke','none');
    svg.append(path);
    return svg;
  }
  if (name === 'more') svg.classList.add('menu-more-icon');
  if (name === 'scout') {
    const symbolRef = document.createElementNS(ns, 'use');
    symbolRef.setAttribute('href', '#home-icon-scout');
    svg.append(symbolRef);
    return svg;
  }
  if (iconPaths[name]) path.setAttribute('d', iconPaths[name]);
  if(previewIconShapes[name]){for(const [tag,attrs] of previewIconShapes[name]){const node=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);svg.append(node)}}else svg.append(path);
  if(compose)svg.lastElementChild.classList.add('chat-pencil');
  return svg;
}
// Preserve each destination's accessible name and native button/link behavior.
function openInIcon(control) {
  const label = control.textContent;
  control.title = label;
  control.setAttribute('aria-label', label);
  control.classList.add('icon-button', 'open-in-icon');
  control.replaceChildren(outlineIcon('externalLink'));
  return control;
}
function creationIcon(name) {
  const svg = outlineIcon(name);
  svg.classList.add('creation-icon');
  const symbol = document.createElementNS(svg.namespaceURI,'g');
  symbol.append(...svg.children);
  symbol.setAttribute('transform', 'scale(.93)');
  svg.append(symbol);
  symbol.setAttribute('stroke-width', '1.8');
  const badge = document.createElementNS(svg.namespaceURI, 'circle');
  badge.setAttribute('cx', '18');
  badge.setAttribute('cy', '18');
  badge.setAttribute('r', '5');
  badge.setAttribute('fill', 'var(--create-badge-bg, #000)');
  const plus = document.createElementNS(svg.namespaceURI, 'path');
  plus.setAttribute('d', 'M18 15.5v5M15.5 18h5');
  svg.append(badge, plus);
  return svg;
}

function ribbonTool(label, glyph, action, showLabel = false) {
  const control = button('', action, 'ribbon-tool');
  control.title = label;
  control.setAttribute('aria-label', label);
  if (glyph === 'libraryList') control.classList.add('toolbar-group-start');
  control.append(typeof glyph === 'string' ? outlineIcon(glyph) : glyph);
  if (showLabel) control.append(element('span', label));
  return control;
}

function pageCreate(label, glyph, action) {
  const isNew = label.startsWith('New ');
  const control = ribbonTool(label, isNew ? outlineIcon('plus') : creationIcon(glyph), action);
  if (isNew) control.append(element('span', 'New'));
  control.classList.add('page-create');
  return control;
}

function toolbarSearch(input) {
  const label=element('label','','library-search');
  label.append(outlineIcon('find'),input);
  return label;
}

function ribbonGroup(label, ...controls) {
  const group = element('div', '', 'ribbon-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const items = element('div', '', 'ribbon-controls');
  items.append(...controls);
  group.append(items, element('small', label));
  return group;
}

function ribbonSelect(label, options, change) {
  const select = element('select');
  select.title = label;
  select.setAttribute('aria-label', label);
  for (const value of options) select.append(new Option(value, value));
  select.onchange = () => change(select.value);
  return select;
}

function insertText(control,text) {
  control.setRangeText(text,control.selectionStart,control.selectionEnd,'end');
  control.focus();
  control.dispatchEvent(new Event('input',{bubbles:true}));
}

function workspaceFileIcon(type) {
  const glyph=types[type]?.[0] || 'doc';
  return ['Doc','Slide','Sheet','Folder','Note','Chat'].includes(type)
    ? workspaceTabIcon(type,glyph) : outlineIcon(glyph);
}

function icon(type) {
  const node = element('span', '', 'file-icon');
  node.append(workspaceFileIcon(type));
  node.setAttribute('aria-hidden', 'true');
  return node;
}
let homeChatFolderId=null;
function openHomeFolder(id){
  const parent=files.find(f=>f.id===id && isContainer(f) && !f.trash);
  if(!parent || !closeEditor(()=>openHomeFolder(id)))return;
  navigate('Home');homeChatFolderId=id;
  openAssistantThread(null,false,parent);render();workspaceNavigation.changed();
}
let railTabTitle = null;
function navigate(next, parent = null, plugin = null, sectionTitle = null, selection = null) {
  if(next==='Project'||next==='Projects')next=parent?'Home':'Folders';
  workspaceNavigation.remember();
  if (!closeEditor(()=>navigate(next,parent,plugin,sectionTitle,selection))) return;
  railTabTitle = sectionTitle;
  homeChatFolderId=null;
  if (parent) libraryPreviews.recordOpen(parent);
  const changed = view !== next || folder !== parent || library.spaceSection !== selection?.spaceSection;
  library = libraryDefaults();
  view = next;
  if(view==='Trash')library.trashSection=trashViews.section(selection?.section);
  if(spaceSections.has(selection?.spaceSection))library.spaceSection=selection.spaceSection;
  if(view==='CRM')restoreCrmSelection(selection || {});
  if(workspaceTools.has(view))workspaceTools.restore(view,selection);
  selectedPlugin = plugin;
  folder = parent;
  render();
  workspaceNavigation.changed();
  window.syncMeetingCallStage?.();
  document.dispatchEvent(new Event('workspace-page-navigated'));
  if(changed || plugin) workspaceNavigation.scroller().scrollTo(0,0);
  if(changed && !matchMedia('(prefers-reduced-motion: reduce)').matches && workspacePreference('sidebarMotion')!=='off')
    $('workspace-content').animate([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:150,easing:'ease-out'});
}
let menuTrigger;
function closeFileMenu() {
  const menu = $('file-menu');
  if (menu.matches(':popover-open')) menu.hidePopover();
  menuTrigger?.setAttribute('aria-expanded', 'false');
  menuTrigger = undefined;
}
function historyItemRow(file,link){
  const row=element('div','','scout-history-row');
  row.append(link,actionTrigger(file));
  if(file.assistantChat)scoutChatStatus.attach(row,file.id);
  return row;
}
function actionTrigger(file) {
  const actions = button('', () => showFileMenu(file, actions), 'icon-button file-actions');
  actions.dataset.id = file.id;
  actions.setAttribute('aria-label', 'Actions for ' + file.name);
  actions.setAttribute('aria-controls', 'file-menu');
  actions.setAttribute('aria-expanded', 'false');
  actions.title = 'File actions';
  const dots = outlineIcon('more');
  dots.classList.add('action-dots');
  actions.append(dots);
  return actions;
}
function showFileMenu(file, trigger) {
  const wasOpen = menuTrigger === trigger && $('file-menu').matches(':popover-open');
  closeFileMenu();
  if (wasOpen) return;

  const menu = $('file-menu');
  const historyRow=trigger.closest('.scout-history-row');
  const original=file.cloudOriginal && providerLink(file.cloudOriginal,'Open cloud original');
  if (file.sharedDocument) menu.replaceChildren(button('Open file', () => { closeFileMenu(); betaOpenShared(file); }));
  else if (file.trash) menu.replaceChildren(
    button('Restore', () => { closeFileMenu(); if(restoreFile(file)){const restored=files.find(f=>f.id===file.id);if(restored)workspaceConfirm('Restored '+restored.name+'. Open it now?','Open restored item').then(ok=>{if(ok)openWorkspaceFile(restored)})} }),
    ...(workspaceStorage.getItem(shareKey(file)) ? [button('Manage share link', () => { closeFileMenu(); managePublishedShare(file); })] : []),
    button('Delete permanently', () => { closeFileMenu(); manageFile(file, 'Delete permanently'); }, 'delete-action')
  );
  else menu.replaceChildren(
    button('Related work',()=>{closeFileMenu();showRelatedWork(file)}),
    button('Edit tags',()=>{closeFileMenu();editWorkspaceTags(file.id)}),
    button('Create linked task',()=>{closeFileMenu();sourceTaskDialog({kind:'file',id:file.id,name:file.name})}),
    button(isContainer(file) ? 'Open ' + file.type.toLowerCase() : 'Open file', () => {
      closeFileMenu();
      openWorkspaceFile(file);
    }),
    ...(file.type === 'Doc' && (!file.officeExtension || file.officeExtension === 'docx')
      ? [button('Mail merge', () => { closeFileMenu(); documentMailMerge(file); })] : []),
    ...(file.type === 'Note' ? noteFileActions(file) : []),
    ...(file.type === 'Sheet' ? [button('Build report', () => { closeFileMenu(); reportFromWorksheet(file); })] : []),
    ...((workspaceHasServer || hasFileRoles(file)) && !file.responseSourceForm && !['PDF','Database','Snippet'].includes(file.type) ? [button('Share', () => { closeFileMenu(); manageShare(file); })] : []),
    button('Rename', () => { closeFileMenu(); manageFile(file, 'Rename'); }),
    button('Move to folder', () => { closeFileMenu(); manageFile(file, 'Move'); }),
    ...(original ? [original] : []),
    button('Make a copy', () => { closeFileMenu(); duplicateFile(file); }),
    ...(supportsOfficeTemplate(file)?[button(isWorkspaceTemplate(file)?'Remove from templates':'Use as template',()=>{
      closeFileMenu();
      save(files.map(item=>item.id===file.id?{...item,officeTemplate:!isWorkspaceTemplate(item)}:item));
    })]:[]),
    ...(file.officeBlob ? [button('Version history', () => { closeFileMenu(); showOfficeHistory(file); })] : []),
    ...((roleFileTypes.has(file.type) || ['Database','Snippet'].includes(file.type))?[button('Export Synchronous file',()=>{closeFileMenu();exportSynchronousFile(file);})]:[]),
    button('Export ' + (file.officeExtension?.toUpperCase() ?? nativeExport[file.type]?.[0] ?? exportFormat(file)[0]), () => { closeFileMenu(); exportFile(file); }),
    ...(file.type === 'Sheet' ? [button('Export CSV', () => { closeFileMenu(); exportWorksheetCsv(file); })] : []),
    button('Move to Trash', () => { closeFileMenu(); trashFile(file); }, 'delete-action'),
    ...(historyRow ? [] : [button(file.starred ? 'Remove from Starred' : 'Add to Starred', () => {
      const history = trigger.closest('#assistant-history-list');
      const previousGroup = trigger.closest('section')?.getAttribute('aria-label');
      closeFileMenu();
      save(files.map(item => item.id === file.id ? { ...item, starred: !item.starred } : item));
      const candidates = [...(history || document).querySelectorAll('.file-actions')].filter(item=>item.dataset.id===file.id && item.getClientRects().length);
      const replacement = candidates.find(item=>item.closest('section')?.getAttribute('aria-label')===previousGroup) || candidates[0];
      (replacement ?? (history ? $('assistant-library-new') : document.querySelector('.library-toolbar:not([hidden]) .library-search input') ?? $('sort'))).focus({preventScroll:true});
    })])
  );
  if(historyRow && !file.trash && !file.sharedDocument){
    const toggle=(label,key)=>button(label,()=>{
      closeFileMenu();
      save(files.map(item=>item.id===file.id ? {...item,[key]:!item[key]} : item));
    });
    // Keep the full file menu, with frequent sidebar actions first.
    menu.prepend(toggle(file.starred?'Unstar':'Star','starred'),
      toggle(file.tabPinned?'Unpin':'Pin','tabPinned'),
      button('Add to folder',()=>{
        closeFileMenu();
        const excluded=new Set(fileTree(file).map(item=>item.id));
        chooseLibraryItem('Add to folder',files.filter(item=>!item.trash && isContainer(item) && !excluded.has(item.id)),
          folder=>save(files.map(item=>item.id===file.id ? {...item,parent:folder.id} : item)));
      }));
  }
  menuTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  menu.showPopover({ source: trigger });
  const position = trigger.getBoundingClientRect();
  if(historyRow){
    const row=historyRow.getBoundingClientRect();
    const left=row.right+6+menu.offsetWidth<=window.innerWidth-8 ? row.right+6 : row.left-menu.offsetWidth-6;
    if(left>=8){
      menu.style.left=left+'px';
      menu.style.top=Math.max(8,Math.min(position.top,window.innerHeight-menu.offsetHeight-8))+'px';
      menu.firstElementChild.focus({preventScroll:true});
      return;
    }
  }
  menu.style.left = Math.max(8, position.right - menu.offsetWidth) + 'px';
  menu.style.top = (position.bottom + menu.offsetHeight + 12 <= window.innerHeight
    ? position.bottom + 4 : Math.max(8, position.top - menu.offsetHeight - 4)) + 'px';
  menu.firstElementChild.focus({preventScroll:true});
}

const sidebarTypes = ['Database','Snippet', 'Folder', 'Chat', 'Doc', 'Slide', 'Sheet', 'Chart', 'Note', 'Form', 'Drawing','PDF'];

const homeActivityKey='synchronous.homeActivity';
const homeActivityMaxWeeks=52;
let disposeActivityPage;
function activityDateKey(day) {
  return day.getFullYear()+'-'+String(day.getMonth()+1).padStart(2,'0')+'-'+String(day.getDate()).padStart(2,'0');
}
function readHomeActivity() {
  try { return JSON.parse(workspaceStorage.getItem(homeActivityKey) || '{}') || {}; }
  catch { return {}; }
}
const activityTimingKey='synchronous.activeTime';
const activitySampleMs=5000;
const activityIdleMs=60000;
const activityApps=new Map([
  ['Docs','Docs'],['Sheets','Sheets'],['Slides','Slides'],['Charts','Charts'],
  ['Notes','Notes'],['Forms','Forms'],['Drawings','Drawings'],['Chats','Chats'],
  ['Email','Mail']
]);
let activeActivityApp='Other';
let activityLastInput=Date.now();
let activityLastSample=activityLastInput;
let activityWasForeground=!document.hidden && document.hasFocus();
// The Activity page and the Settings profile can both be visible in the same tab.
const activityTimeUpdates=new Set();
function readActivityTiming() {
  try { return JSON.parse(workspaceStorage.getItem(activityTimingKey) || '{}') || {}; }
  catch { return {}; }
}
function sampleActivityTime() {
  const now=Date.now();
  const start=Math.max(activityLastSample,now-activitySampleMs);
  const end=Math.min(now,activityLastInput+activityIdleMs);
  const foreground=activityWasForeground;
  activityWasForeground=!document.hidden && document.hasFocus();
  activityLastSample=now;
  if(!foreground || end<=start) return;
  const timing=readActivityTiming();
  const days=timing.days || {};
  let cursor=start;
  while(cursor<end){
    const time=new Date(cursor),date=activityDateKey(time);
    const remainingHour=3600000-time.getMinutes()*60000-time.getSeconds()*1000-time.getMilliseconds();
    const stop=Math.min(end,cursor+remainingHour);
    const day=days[date] || {hours:Array(24).fill(0),sessions:0};
    const elapsed=stop-cursor;
    day.hours[time.getHours()]+=elapsed;
    day.apps ||= {};
    day.apps[activeActivityApp]=(day.apps[activeActivityApp] || 0)+elapsed;
    if(cursor===start && (!timing.lastActive || start-timing.lastActive>=30*60000)) day.sessions++;
    days[date]=day;
    cursor=stop;
  }
  const earliest=new Date(now);
  earliest.setDate(earliest.getDate()-29);
  try {
    workspaceStorage.setItem(activityTimingKey,JSON.stringify({
      lastActive:end,
      days:Object.fromEntries(Object.entries(days).filter(([date])=>date>=activityDateKey(earliest)))
    }));
    for(const refresh of activityTimeUpdates)refresh();
  } catch {}
}

function switchActivityApp(app) {
  if(app===activeActivityApp) return;
  sampleActivityTime();
  activeActivityApp=app;
}

function listenForActivityInput(target) {
  for(const type of ['pointerdown','pointermove','keydown','wheel','input']){
    target.addEventListener(type,event=>{
      const app=event.target?.closest?.('#assistant-panel') ? 'Other' : activityApps.get(activeSidebarPage()) || 'Other';
      switchActivityApp(app);
      const now=Date.now();
      if(!activityWasForeground || now-activityLastInput>=activityIdleMs) sampleActivityTime();
      activityLastInput=now;
    },{capture:true,passive:true});
  }
}
listenForActivityInput(document);
document.addEventListener('load',event=>{
  if(event.target instanceof HTMLIFrameElement){
    try {
      if(event.target.contentDocument) listenForActivityInput(event.target.contentDocument);
    } catch {}
  }
},true);
document.addEventListener('visibilitychange',sampleActivityTime);
window.addEventListener('focus',sampleActivityTime);
window.addEventListener('blur',sampleActivityTime);
window.addEventListener('pagehide',sampleActivityTime);
setInterval(sampleActivityTime,activitySampleMs);

function recordHomeActivity(count) {
  const activity=readHomeActivity(),today=new Date(),key=activityDateKey(today);
  const earliest=new Date(today);
  earliest.setDate(earliest.getDate()-(homeActivityMaxWeeks*7-1));
  activity[key]=(Number(activity[key]) || 0)+count;
  try {
    workspaceStorage.setItem(homeActivityKey,JSON.stringify(Object.fromEntries(
      Object.entries(activity).filter(([day])=>day>=activityDateKey(earliest)))));
  } catch {}
}
function createActivityTooltip(target) {
  const tooltip=element('div','','home-activity-tooltip');
  tooltip.setAttribute('popover','manual');
  tooltip.setAttribute('role','tooltip');
  target.append(tooltip);
  function showActivityTooltip(dot,label) {
    const rect=dot.getBoundingClientRect();
    tooltip.textContent=label;
    if(!tooltip.matches(':popover-open')) tooltip.showPopover();
    const width=tooltip.offsetWidth,height=tooltip.offsetHeight;
    tooltip.style.left=Math.max(8,Math.min(rect.left+rect.width/2-width/2,innerWidth-width-8))+'px';
    tooltip.style.top=(rect.top>=height+12 ? rect.top-height-6 : rect.bottom+6)+'px';
  }
  function hide(event){
    if(!tooltip.matches(':popover-open'))return;
    if(event?.key==='Escape'){
      event.preventDefault();
      event.stopPropagation();
    }
    tooltip.hidePopover();
  }
  return {show:showActivityTooltip,hide};
}
function renderActivityHeatmap(target, onRange) {
  const {show:showActivityTooltip,hide:hideActivityTooltip}=createActivityTooltip(target);
  const calendar=element('div','','home-activity-grid');
  calendar.setAttribute('role','group');
  let visibleWeeks=0;
  const observer=new ResizeObserver(([entry])=>{
    if(!entry.contentRect.width) return;
    const styles=getComputedStyle(calendar);
    const square=parseFloat(styles.gridTemplateRows.split(' ')[1]);
    const gap=parseFloat(styles.columnGap);
    const weeks=Math.max(1,Math.min(homeActivityMaxWeeks,Math.floor((entry.contentRect.width-26)/(square+gap))));
    if(weeks===visibleWeeks) return;
    visibleWeeks=weeks;
    hideActivityTooltip();
    calendar.replaceChildren();
    calendar.setAttribute('aria-label','File activity for '+weeks+' weeks');
    const counts=readHomeActivity(),today=new Date();
    const monthEnd=new Date(today.getFullYear(),today.getMonth()+1,0);
    const daysShown=(weeks-1)*7+monthEnd.getDay()+1;
    const firstDay=new Date(monthEnd);
    firstDay.setDate(monthEnd.getDate()-daysShown+1);
    target.style.setProperty('--activity-weeks',weeks);
    const monthFormat=new Intl.DateTimeFormat(undefined,{month:'short'});
    const dayFormat=new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric',year:'numeric'});
    for (const [label,row] of [['Mon',3],['Wed',5],['Fri',7]]) {
      const weekday=element('span',label,'home-activity-weekday');
      weekday.style.gridRow=row;
      weekday.setAttribute('aria-hidden','true');
      calendar.append(weekday);
    }
    const secondWeekEnd=new Date(firstDay);
    secondWeekEnd.setDate(firstDay.getDate()+13);
    let total=0;
    const dots=[];
    for(let index=0;index<daysShown;index++){
      const day=new Date(firstDay);
      day.setDate(firstDay.getDate()+index);
      const column=2+Math.floor(index/7);
      const count=Number(counts[activityDateKey(day)]) || 0;
      const upcoming=day>today;
      if(!upcoming)total+=count;
      const label=upcoming ? dayFormat.format(day)+' · Upcoming' :
        count+' '+(count===1?'commit':'commits')+' on '+dayFormat.format(day);
      const dot=button('',()=>showActivityTooltip(dot,label),'home-activity-dot');
      dot.style.gridRow=2+index%7;
      dot.style.gridColumn=column;
      dot.dataset.level=upcoming?'future':count===0?'0':count<3?'1':count<6?'2':'3';
      dot.setAttribute('aria-label',label);
      const isToday=activityDateKey(day)===activityDateKey(today);
      if(isToday) dot.setAttribute('aria-current','date');
      dot.tabIndex=isToday?0:-1;
      dot.addEventListener('pointerenter',()=>showActivityTooltip(dot,label));
      dot.addEventListener('pointerleave',()=>{if(document.activeElement!==dot) hideActivityTooltip();});
      dot.addEventListener('focus',()=>showActivityTooltip(dot,label));
      dot.addEventListener('blur',()=>hideActivityTooltip());
      dot.addEventListener('keydown',event=>{
        if(event.key==='Escape'){
          hideActivityTooltip(event);
          return;
        }
        const shift={ArrowUp:-1,ArrowDown:1,ArrowLeft:-7,ArrowRight:7}[event.key];
        if(!shift) return;
        event.preventDefault();
        const target=dots[index+shift];
        if(!target) return;
        dot.tabIndex=-1;
        target.tabIndex=0;
        target.focus();
      });
      dots.push(dot);
      calendar.append(dot);
      if(day.getDate()===1 || (index===0 && day.getMonth()===secondWeekEnd.getMonth())){
        const month=element('span',monthFormat.format(day),'home-activity-month');
        month.style.gridColumn=column;
        month.setAttribute('aria-hidden','true');
        calendar.append(month);
      }
    }
    onRange?.(total,firstDay,today);
  });
  observer.observe(calendar);
  target.append(calendar);
  return ()=>observer.disconnect();
}

function renderActivityAnalytics(heatmap,profileStats) {
  const analytics=element('div','','activity-analytics');
  const stats=element('div','','activity-metrics');
  const counts=readHomeActivity();
  // Use the same local calendar days as the Commits grid. Today has until midnight to extend a streak.
  const day=new Date();
  let consecutive=true,streak=0,longest=0,run=0,peak=0,peakDate='';
  for(let i=0;i<homeActivityMaxWeeks*7;i++){
    const commits=Number(counts[activityDateKey(day)]) || 0;
    if(commits>peak){peak=commits;peakDate=day.toLocaleDateString();}
    if(i>0 && !commits)consecutive=false;
    if(consecutive && commits)streak++;
    run=commits?run+1:0;
    longest=Math.max(longest,run);
    day.setDate(day.getDate()-1);
  }
  const sessionValue=element('strong','','activity-metric-value');
  const peakValue=element('strong','','activity-metric-value');
  const average=element('strong','','activity-metric-value');
  let profileAverage;
  if(profileStats){
    profileAverage=element('strong');
    for(const [label,value,detail] of [
      ['Sessions',sessionValue,'Last 30 days · 30-minute inactivity cutoff'],
      ['Peak day',peak.toLocaleString(),peakDate?'Most commits in a day · '+peakDate:'Most commits in a day'],
      ['Avg',profileAverage,'Daily average time this week'],
      ['Longest streak',longest.toLocaleString(),'Longest recorded run of days with commits'],
      ['Current streak',streak.toLocaleString(),'Consecutive days with commits']
    ]){
      const metric=element('div');
      metric.title=detail;
      metric.append(value,element('small',label));
      profileStats.append(metric);
    }
  }else for(const [label,icon,value,detail] of [
    ['Sessions','sessionWindow',sessionValue,'Last 30 days · 30-minute inactivity cutoff'],
    ['Streak','activityFlame',element('strong',streak+' '+(streak===1?'day':'days'),'activity-metric-value'),'Consecutive days with commits'],
    ['Peak','activityHourglass',peakValue,'Most active time today']
  ]){
    const card=element('section','','activity-page-panel');
    const heading=element('h2');
    heading.append(outlineIcon(icon),element('span',label));
    heading.title=detail;
    card.append(heading,value);
    stats.append(card);
  }

  const charts=element('div','','activity-analytics-charts');
  const timePanel=element('section','','activity-page-panel');
  const summary=element('div','','activity-time-average');
  summary.append(element('small','Avg'),average);
  const timeTooltip=createActivityTooltip(timePanel);
  const plot=element('div','','activity-time-plot');
  const axis=element('div','','activity-time-axis');
  axis.setAttribute('aria-hidden','true');
  for(const [text,position] of [['12h',0],['6h',50],['0h',100]]){
    const label=element('span',text);
    label.style.top=position+'%';
    axis.append(label);
  }
  const chart=element('div','','activity-time-chart');
  chart.setAttribute('role','group');
  chart.setAttribute('aria-label','Active time by day this week');
  const ticks=element('div','','activity-time-ticks');
  ticks.setAttribute('aria-hidden','true');
  const hourFormat=new Intl.DateTimeFormat(undefined,{hour:'numeric'});
  const hourLabel=hour=>hourFormat.format(new Date(2000,0,1,hour));
  const weekdayFormat=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'short',day:'numeric'});
  const duration=(ms,compact=false)=>{
    const seconds=Math.floor(ms/1000),minutes=Math.floor(seconds/60);
    if(minutes>=60)return Math.floor(minutes/60)+(compact?'h ':' hr ')+(minutes%60)+(compact?'m':' min');
    return minutes ? minutes+(compact?'m':' min') : seconds+(compact?'s':' sec');
  };
  const bars=['','M','','W','','F',''].map(label=>{
    const bar=element('span','','activity-time-bar');
    bar.setAttribute('role','img');
    bar.tabIndex=0;
    const showDuration=()=>timeTooltip.show(bar,bar.getAttribute('aria-label'));
    bar.addEventListener('pointerenter',showDuration);
    bar.addEventListener('pointerleave',()=>{if(document.activeElement!==bar) timeTooltip.hide();});
    bar.addEventListener('focus',showDuration);
    bar.addEventListener('blur',timeTooltip.hide);
    bar.addEventListener('click',showDuration);
    bar.addEventListener('keydown',event=>{if(event.key==='Escape') timeTooltip.hide(event);});
    const fill=element('i');
    bar.append(fill);
    chart.append(bar);
    ticks.append(element('span',label));
    return [bar,fill];
  });
  plot.append(axis,chart,ticks);
  const tasks=element('section','','activity-page-panel activity-tasks-panel');
  tasks.append(element('h2','Tasks'),element('small','Active time by app · today'));
  const taskList=element('ul','','activity-task-list');
  const taskRows=[...new Set(activityApps.values()),'Other'].map(app=>{
    const row=element('li');
    const track=element('span','','activity-task-track');
    track.setAttribute('aria-hidden','true');
    const fill=element('span');
    track.append(fill);
    row.append(element('span',app),track);
    taskList.append(row);
    return {app,fill,row};
  });
  tasks.append(taskList);
  const updateActivityTime=()=>{
    const now=new Date(),start=new Date(now);
    start.setDate(now.getDate()-29);
    const days=readActivityTiming().days || {};
    const today=activityDateKey(now);
    const hours=days[today]?.hours || Array(24).fill(0);
    const max=Math.max(...hours);
    let sessions=0;
    for(const [date,day] of Object.entries(days)){
      if(date>=activityDateKey(start) && date<=today) sessions+=day.sessions;
    }
    sessionValue.textContent=sessions.toLocaleString();
    peakValue.textContent=max ? hourLabel(hours.indexOf(max)) : '—';
    const totalMs=hours.reduce((sum,ms)=>sum+ms,0);

    const apps=days[today]?.apps || {};
    const knownTime=taskRows.reduce((sum,{app})=>app==='Other'?sum:sum+(apps[app] || 0),0);
    const taskValues=taskRows.map(({app})=>app==='Other'?Math.max(0,totalMs-knownTime):apps[app] || 0);
    const taskMax=Math.max(1,...taskValues);
    taskRows.forEach(({app,fill,row},index)=>{
      const value=taskValues[index];
      fill.style.width=(value/taskMax*100)+'%';
      row.title=app+': '+duration(value);
      row.setAttribute('aria-label',row.title);
    });
    const weekStart=new Date(now);
    weekStart.setDate(now.getDate()-now.getDay());
    const week=bars.map((_,index)=>{
      const day=new Date(weekStart);
      day.setDate(weekStart.getDate()+index);
      const value=days[activityDateKey(day)]?.hours.reduce((sum,ms)=>sum+ms,0) || 0;
      return {day,value};
    });
    const elapsedDays=week.slice(0,now.getDay()+1);
    const dailyAverage=elapsedDays.reduce((sum,{value})=>sum+value,0)/elapsedDays.length;
    average.textContent=duration(dailyAverage);
    if(profileAverage)profileAverage.textContent=duration(dailyAverage,true);
    bars.forEach(([bar,fill],index)=>{
      const {day,value}=week[index];
      const label=weekdayFormat.format(day)+': '+duration(value);
      bar.setAttribute('aria-label',label);
      fill.style.height=Math.min(100,value/(12*3600000)*100)+'%';
      fill.classList.toggle('today',index===now.getDay());
    });
  };
  updateActivityTime();
  timePanel.append(element('h2','Time'),summary,element('small','Daily average this week · local time'),plot);

  const models=element('section','','activity-page-panel activity-model-panel');
  models.append(element('h2','Models'),element('small','Share of completed requests · last 30 days'));
  const breakdown=element('div','','activity-model-breakdown');
  models.append(breakdown);
  void loadActivityModelUsage(breakdown);
  charts.append(timePanel,models,tasks);
  if(!profileStats)analytics.append(stats);
  analytics.append(heatmap,charts);
  activityTimeUpdates.add(updateActivityTime);
  return {analytics,stop:()=>activityTimeUpdates.delete(updateActivityTime)};
}

const activityModelLabels=new Map([...scoutModelNames].map(([id,label])=>[id.replace(/[^a-z0-9]/g,''),label]));

function drawActivityModels(target,rows) {
  const counts=new Map([...activityModelLabels.values()].map(name=>[name,0]));
  for(const {model,requests} of rows || []){
    if(!Number.isFinite(requests) || requests<=0) continue;
    const id=String(model).toLowerCase().replace(/^.*[/:]/,'').replace(/-\d{4}-?\d{2}-?\d{2}$/,'').replace(/[^a-z0-9]/g,'');
    const name=activityModelLabels.get(id) || activityModelLabels.get('claude'+id) || 'Other models';
    counts.set(name,(counts.get(name)||0)+requests);
  }
  const total=[...counts.values()].reduce((sum,count)=>sum+count,0);
  const percent=new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:1});
  const legend=element('ul','','activity-model-legend');
  const stops=[];
  let offset=0,index=0;
  for(const [name,count] of counts){
    const shade='var(--model-shade-'+(++index)+')';
    const share=total ? count/total : 0;
    if(share){
      const end=offset+share*100;
      stops.push(shade+' '+offset+'% '+end+'%');
      offset=end;
    }
    const row=element('li');
    const bullet=element('span','','activity-model-mark');
    bullet.style.backgroundColor=shade;
    bullet.setAttribute('aria-hidden','true');
    row.append(bullet,element('span',name));
    if(rows) row.append(element('small',percent.format(share)));
    legend.append(row);
  }
  const donut=element('div','','activity-model-donut');
  if(stops.length) donut.style.backgroundImage='conic-gradient('+stops.join(',')+')';
  const center=element('div');
  if(rows) center.append(element('strong',total.toLocaleString()),element('small','requests'));
  donut.append(center);
  target.replaceChildren(donut,legend);
}

async function loadActivityModelUsage(target) {
  const chart=element('div','','activity-model-chart');
  const status=element('p','Loading model usage…','activity-analytics-status');
  status.setAttribute('role','status');
  target.append(chart);
  drawActivityModels(chart);
  if(!workspaceHasServer && !workspaceStaticPreview) return;
  target.append(status);
  try {
    const response=await fetch(scoutEndpoint('usage','days=30'),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(response.status===401 || response.status===403){
      status.textContent='Sign in to view your Scout model usage.';
      return;
    }
    if(!response.ok) throw Error('Could not load model usage.');
    const {rows,scope}=await response.json();
    drawActivityModels(chart,rows);
    status.textContent=rows.length && scope==='server-session' ? 'Requests recorded since the server started.' :
      !rows.length ? 'No Scout model requests recorded in this period.' : '';
    status.hidden=!status.textContent;
  } catch {
    status.textContent='Could not load model usage.';
  }
}

function createActivityDashboard(profileStats) {
  const heatmap=element('section','','activity-page-panel activity-commits-panel');
  heatmap.append(element('h2','Commits'));
  const disconnect=renderActivityHeatmap(heatmap);
  const today=new Date(),start=new Date(today);
  start.setDate(today.getDate()-29);
  const first=activityDateKey(start),last=activityDateKey(today);
  const contributions=Object.entries(readHomeActivity()).reduce((total,[date,count])=>
    date>=first && date<=last ? total+(Number(count) || 0) : total,0);
  const footer=element('div','','activity-commits-footer');
  footer.append(element('span','You have '+contributions.toLocaleString()+
    (contributions===1?' contribution':' contributions')+' in the last 30 days'));
  const legend=element('span','','activity-commits-legend');
  legend.append(element('span','Less'));
  for(let level=0;level<4;level++){
    const swatch=element('span','','home-activity-dot');
    swatch.dataset.level=level;
    swatch.setAttribute('aria-hidden','true');
    legend.append(swatch);
  }
  legend.append(element('span','More'));
  footer.append(legend);
  heatmap.append(footer);

  const {analytics,stop}=renderActivityAnalytics(heatmap,profileStats);
  return {analytics,dispose(){disconnect();stop();}};
}

function renderActivityPage(target) {
  const page=element('section','','activity-page');
  const dashboard=createActivityDashboard();
  disposeActivityPage=dashboard.dispose;
  drawWorkspaceActivity(page,dashboard.analytics);
  target.append(page);
}

function homeNotificationText() {
  const sync=$('workspace-sync-error');
  return sync.hidden ? '' : sync.textContent.trim();
}

function workspaceAppIcon(name) {
  if(['mail','message'].includes(name)){
    const icon=workspaceTabIcon('Page',name);
    icon.classList.add('home-app-icon');
    return icon;
  }
  if (!Object.hasOwn(twoToneIcons,name) && !$('home-icon-' + name)) return outlineIcon(name);
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('class', 'home-app-icon');
  if(name==='activity')icon.classList.add('hub-activity-icon');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  if(Object.hasOwn(twoToneIcons,name)){
    icon.style.stroke='none';
    icon.innerHTML=twoToneIcons[name];
    return icon;
  }
  const artwork = document.createElementNS(icon.namespaceURI, 'use');
  artwork.setAttribute('href', '#home-icon-' + name);
  icon.append(artwork);
  return icon;
}

function renderHome() {
  drawHomeInbox($('home-grid'));
}

function fileMatchesQuery(file, query) {
  if (file.name.toLowerCase().includes(query) || workspaceFileTags(file).some(tag=>tag.toLocaleLowerCase().includes(query))) return true;
  if (file.trash) return false;
  const terms = [file.officeExcerpt, ...(file.note?.labels || [])];
  if(file.type==='PDF')terms.push(...(file.content?.annotations||[]).map(mark=>mark.text));
  if (file.type === 'Note') terms.push(noteText(file));
  if (file.type === 'Doc' && !file.officeBlob) terms.push(documentContent(file).textContent);
  if (file.type === 'Form') terms.push(file.content.description,...(file.content.fields || file.content.questions || []).map(q=>typeof q==='string' ? q : q.label));
  if (file.type === 'Chat') terms.push(...file.content.slice(-500).map(messageText));
  if (file.type === 'Snippet') terms.push(file.content);
  if (file.type === 'Database') terms.push(databaseSearchText(file.content));
  if (file.type === 'Chart') terms.push(file.content.source.name,...file.content.columns,...file.content.pages.flatMap(p=>[p.name,...p.visuals.map(v=>v.title)]));
  if (file.type === 'Folder') for(const task of file.tasks || []) terms.push(task.title,task.assignee,task.description);
  if (file.type === 'Sheet' && !file.officeBlob) for (const sheet of workbookSheets(file.content)) {
    terms.push(sheet.name);for(const row of sheet.rows.slice(0,500)) terms.push(row.join(' '));
  }
  if (file.type === 'Slide' && !file.officeBlob) for(const [title,body,,right] of file.content) terms.push(title,body,right);
  return terms.some(term=>typeof term==='string' && term.toLowerCase().includes(query));
}

function activeSidebarPage() {
  const editing=activeEditor?.type;
  if(editing && types[editing]) return types[editing][1];
  const current=files.find(f=>f.id===folder);
  return current && types[current.type] ? types[current.type][1] : view;
}
function syncSidebarSelection() {
  const current=activeSidebarPage();
  switchActivityApp(activityApps.get(current) || 'Other');
  for(const link of $('nav').querySelectorAll('[data-view]')) {
    const selected=link.dataset.view===current;
    link.classList.toggle('active',selected);
    if(selected) link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  }
}
function buildWorkspaceNav(){
  $('nav').replaceChildren();
  const providerLinks = providerViews.map(label => [label, connectors[label]]);
  const groups = [
    [['Home', 'draft'], ['Activity', 'chart'], ['Plugins', 'plug']],
    [['Recent', 'recent'], ['Shared','link'], ['Scheduled', 'calendar'], ['Starred', 'star'], ['Drafts', 'draft']],
    [...providerLinks, ['Messages', 'message']],
    sidebarTypes.map(type => [types[type][1], types[type][0]]),
    [['Tasks','form'],['CRM','people'],['Code','code'],['Organizations','building'],['Simulations','simulation'],['Agents','agents'],['Trash', 'trash']]
  ];
  for (const [index, links] of groups.entries()) {
    if (index) $('nav').append(element('hr', '', 'nav-divider'));
    for (const [label, name] of links) {
      const item = button('', () => navigate(label));
      item.title = workspaceViewLabel(label);
      item.dataset.view = label;
      item.dataset.icon = name;
      item.append(outlineIcon(name), element('span', workspaceViewLabel(label), 'nav-label'));
      $('nav').append(item);
    }
  }
}
function render() {
  $('collection-actions').hidden=false;
  $('collection-actions').replaceChildren();
  $('file-section').querySelector('.browse-library')?.remove();
  libraryOfficeCandidate=undefined;
  libraryPreviews.reset();
  disposeActivityPage?.();
  disposeActivityPage=undefined;
  closeFileMenu();
  syncAssistantConversation();
  if(view==='Home')window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Home'}));
  refreshAssistantContext();
  const current = files.find(file => file.id === folder);
  $('crumb').textContent = current ? types[current.type][1] + ' / ' + current.name :
    ({pinned:'Pinned',archived:'Archived',deleted:'Deleted',tags:'Tags'}[library.spaceSection] || workspaceViewLabel(view));
  syncSidebarSelection();
  const archived=view==='Trash' && library.trashSection==='archived';
  const connector = archived || connectors[view] || view==='Tasks' || view==='CRM' || workspaceTools.has(view);
  const messages = view === 'Messages';
  const activity = view === 'Activity';
  const shared = view === 'Shared';
  const notes = view === 'Notes';
  disposeCalendar();
  disposeMessages();
  $('local-workspace').replaceChildren();
  const plugins = view === 'Plugins';
  const home = view === 'Home' && !folder;
  $('home-grid').hidden = !home;
  $('workspace-content').classList.toggle('calendar-content', view === 'Calendar');
  $('plugin-detail').hidden = !plugins || !selectedPlugin;
  $('plugin-catalog').hidden = !plugins || Boolean(selectedPlugin);
  $('connector').hidden = !connector && !notes && !messages && !activity && !shared;
  $('file-section').hidden = Boolean(connector) || plugins || home || notes || messages || activity || shared;
  $('folders').replaceChildren();
  $('file-section').querySelector('.project-board')?.remove();
  $('file-section').querySelectorAll(':scope > .file-library-controls, :scope > .project-navigation').forEach(node=>node.remove());
  delete $('file-section').dataset.projectTab;
  if (plugins) {
    refreshPluginAccounts();
    if(selectedPlugin)renderPluginDetail(selectedPlugin);
    else renderPluginCatalog();
    return;
  }
  if(archived)return trashViews.renderArchive($('local-workspace'));
  if(view==='CRM'){renderCrm($('local-workspace'));return;}
  if(workspaceTools.has(view)){workspaceTools.render($('local-workspace'));return;}
  if(view==='Tasks'){renderAllTasks($('local-workspace'));return}
  if (shared) { renderSharedLibrary($('local-workspace')); return; }
  if (activity) { renderActivityPage($('local-workspace')); return; }
  if (notes) { renderNotes($('local-workspace')); return; }
  if (messages) { renderMessages($('local-workspace')); return; }
  if (connector) {
    if (view === 'Calendar') renderMonthCalendar($('local-workspace'));
    else renderLocalWorkspace(view, $('local-workspace'));
    return;
  }
  if (home) {
    renderHome();
    return;
  }
  const kind = sidebarTypes.find(type => types[type][1] === view);
  if (officeDefaults[kind]) {
    prepareOfficeEngine();
    void prepareVisibleOfficeFiles();
  }
  if (kind==='Chart') chartLibrary('plot').catch(()=>{});
  const hiddenSources=isSpaceLibraryPage() ? hiddenSpaceSources() : null;
  const pinned=library.spaceSection==='pinned';
  const matches = files.filter(file => {
    if (hiddenSources) {
      const source=spaceFileSource(file);
      if (hiddenSources.has(source) || (library.spaceAccounts?.size && !library.spaceAccounts.has(source))) return false;
    }
    if (view === 'Trash') return trashViews.matches(file);
    if (file.trash) return false;
    if(pinned)return file.tabPinned;
    if(library.spaceSection==='tags')return workspaceFileTags(file).length>0;
    if (view === 'Starred') return file.starred;
    if (view === 'Recent') return file.type !== 'Folder';
    if (view === 'Home') return file.parent === folder;
    return file.type === kind;
  });
  if (window.betaAccount && officeDefaults[kind] && !hiddenSources?.has('briq') &&
      (!library.spaceAccounts?.size || library.spaceAccounts.has('briq'))) matches.push(...betaLibraryFiles(kind));
  if (current) {
    const parentName = files.find(file => file.id === current.parent)?.name || 'Folders';
    const up=button('',()=>navigate(current.parent?'Home':'Folders',current.parent),'folder folder-parent');
    up.title=up.ariaLabel='Back to '+parentName;
    up.append(outlineIcon('back'),element('span',parentName));$('folders').append(up);
  }
  const section = $('file-section');
  const table = section.querySelector('.table-wrap');
  const grid = $('file-grid');
  const spaceList=view!=='Trash' || library.spaceSection==='deleted';
  function draw() {
    const layout = libraryView();
    section.querySelector('.browse-library')?.remove();
    const shown = filterLibraryFiles(matches);
    if (officeDefaults[kind]) {
      libraryOfficeCandidate=shown.find(canPrepareOfficeFile) || {type:kind};
      scheduleWorkspacePreload();
    }
    table.hidden = true;
    grid.hidden = layout !== 'grid';
    libraryPreviews.reset();
    grid.replaceChildren();
    $('files').replaceChildren();
    if (layout === 'grid') grid.append(...shown.map(file => libraryFileEntry(file, true)));
    else if(shown.length){
      const browser=element('section','','browse-library');
      table.before(browser);
      browseLibrary(shown,browser,spaceList);
    }
    const dateLabel = view === 'Trash' ? 'Deleted' : view==='Recent'?'Opened or updated':'Last updated';
    const sort = library.sort;
    $('sort').textContent = dateLabel + ({newest: ' ↓', oldest: ' ↑'}[sort] || '');
    const headers = table.querySelectorAll('th');
    headers.forEach(header => header.removeAttribute('aria-sort'));
    const byName = sort === 'az' || sort === 'za';
    headers[byName ? 0 : 2].setAttribute('aria-sort', sort === 'az' || sort === 'oldest' ? 'ascending' : 'descending');
    const restricted = library.search.trim() || library.starred || library.days || library.type || library.tag;
    if (!shown.length) {
      const empty = $('empty');
      const title = restricted ? 'No matching files' : current ? 'Empty '+current.type.toLowerCase() : view==='Starred' ? 'No starred files' : view==='Trash' ? (library.trashSection==='recent'?'No recently deleted items':'Trash is empty') : 'No '+(view==='Recent'?'recent files':view.toLowerCase())+' yet';
      if(!restricted && pinned)empty.replaceChildren(driveEmptyState('pin','No pinned files yet','Files you pin appear here.'));
      else if(!restricted && !current && view==='Recent')empty.replaceChildren(emptyPanel('folder','No files yet','Create a file or upload one to Space.'));
      else if(!restricted && !current && view==='Trash' && library.trashSection!=='recent')empty.replaceChildren(emptyPanel('trash','No items in Trash yet','Deleted items will appear here.'));
      else empty.replaceChildren(driveEmptyState(restricted?'find':(types[current?.type||kind]?.[0] || (view==='Trash'?'trash':view==='Starred'?'star':'doc')),title,
        restricted ? 'Try a different search or clear the filters.' : view==='Starred' ? 'Star an item in Space to keep it here.' : view==='Trash' ? (library.trashSection==='recent'?'Items deleted in the last 30 days appear here.':'Deleted items appear here until you restore or permanently delete them.') : ''));
      if (restricted) empty.firstChild.append(button('Clear filters',()=>{Object.assign(library,libraryDefaults());render()}));
    }
    $('empty').hidden = shown.length > 0;
    $('count').textContent = shown.length + (shown.length === 1 ? ' file' : ' files');
  }
  const actions = [], extraActions = [];
  if (canRunOffice && officeDefaults[kind]) extraActions.push(ribbonTool('Import ' + officeDefaults[kind].toUpperCase(), 'import', () => importOfficeFile(kind), true));
  if (canRunOffice && kind === 'Drawing') extraActions.push(ribbonTool('Import diagram', 'import', importDiagram, true));
  if (workspaceHasProviderAPI && (officeDefaults[kind] || kind === 'Folder' || current)) {
    extraActions.push(ribbonTool('Cloud files', 'folder', () => browseCloudFiles(), true));
  }
  const moreActions = [];
  const pick = (label, run, allowed = () => true) => moreActions.push([label, () => {
    const candidates=filterLibraryFiles(matches).filter(file=>!file.sharedDocument && allowed(file));
    const current=libraryView()==='list' && candidates.find(file=>file.id===previewSelectionByPage.get(folder || library.spaceSection || view));
    if(current)run(current);
    else chooseLibraryItem(label,candidates,run);
  }]);
  if (current) moreActions.push(['Build workflow',projectWorkflowDialog]);
  if (kind === 'Folder') {
    actions.push(ribbonTool('Build workflow','layout',()=>projectWorkflowDialog()));
    moreActions.push(['Financial planning pack',()=>openFinancialPlan()]);
    moreActions.push(['Import from CSV',()=>importProjectsCsv()]);
    actions.push(ribbonTool('Add folder task',creationIcon('form'),()=>
      chooseLibraryItem('Choose a folder',filterLibraryFiles(matches),project=>projectTaskDialog(project))));
    moreActions.push(['Export list',()=>{
      const rows=filterLibraryFiles(matches).map(project=>[project.name,(project.tasks || []).length,
        (project.tasks || []).filter(task=>task.status==='Done').length]);
      chartExportCsv('Folders',[['Folder','Tasks','Completed tasks'],...rows]);
    }]);
  }
  if (view === 'Trash') {
    pick('Restore', restoreFile);
    pick('Delete permanently', file => manageFile(file,'Delete permanently'));
  } else {
    if (view === 'Starred') pick('Unstar', file =>
      save(files.map(item => item.id === file.id ? {...item,starred:false} : item)));
    if (view === 'Recent') pick('Add to Starred', file =>
      save(files.map(item => item.id === file.id ? {...item,starred:true} : item)), file => !file.starred);
    if (kind === 'Doc') pick('Version history', showOfficeHistory, file => file.officeBlob);
    if (kind === 'Slide' && canRunOffice) pick('Object click animation',slideTriggerDialog,f=>!f.officeExtension || f.officeExtension==='pptx');
    if (kind === 'Slide' && canRunOffice) pick('Animation timeline',slideTimelineDialog,f=>!f.officeExtension || f.officeExtension==='pptx');
    if (kind === 'Slide' && canRunOffice) pick('Slide narration',slideNarration,f=>!f.officeExtension || f.officeExtension==='pptx');
    if (kind === 'Drawing') pick('Export as SVG', file => exportFile(file,true), file => !file.officeBlob && file.content);
    if (kind === 'Folder') pick('Rename', file => manageFile(file,'Rename'));
    if (kind === 'Form') pick('Export responses', async file => {
      try { chartExportCsv(file.name+' responses', await linkedFormRows({responseSourceForm:file.id})); }
      catch (error) { workspaceAlert(error.message); }
    });
    if (['Doc','Sheet','Slide'].includes(kind)) pick('Save as template', file =>
      save(files.map(item => item.id === file.id ? {...item,officeTemplate:true} : item)), file => supportsOfficeTemplate(file) && !isWorkspaceTemplate(file));
    if (kind === 'Chat') pick('Export transcript', file =>
      downloadFile(file.name+'.txt','text/plain',file.content.map(messageText).join('\n\n')));
    if (kind === 'Sheet') {
      if(canRunOffice){moreActions.push(['Connect a data feed',()=>sheetQueryDialog()],['Power Query M editor',()=>sheetQueryDialog(undefined,true)]);pick('Refresh data query',sheetQueryDialog,file=>Boolean(file.sheetQuery));}
      if(canRunOffice && workspaceStaticPreview)moreActions.push(['Cloud refresh schedules',cloudScheduleDialog]);
      if(canRunOffice)moreActions.push(['Import JSON',importJsonWorksheet],['Combine CSV files',combineCsvWorksheets]);
      pick('Export worksheet as CSV',exportWorksheetCsv);
    }
    if (kind === 'Chart') pick('Export data', file => chartExportCsv(file.name,[file.content.columns,...file.content.rows]), file => Array.isArray(file.content?.rows));
    pick('Move to folder', file => manageFile(file,'Move'));
    pick('Download', file => exportFile(file));
  }
  if (kind === 'Drawing' && workspaceStaticPreview) actions.push(ribbonTool('Shared whiteboards','drawing',sharedWhiteboards));
  if (kind === 'Chart') extraActions.push(ribbonTool('Import report', 'import', importChartReport, true));
  if (['Slide','Doc','Sheet'].includes(kind)) actions.push(ribbonTool('Templates','layout',()=>chooseOfficeTemplate(kind)),
    ribbonTool('Brand kits','paint',()=>manageSlideBrands()));
  if (kind === 'Chart' || kind === 'Form') moreActions.unshift(['Brand kits',()=>manageSlideBrands()]);
  if (kind === 'Sheet') extraActions.push(ribbonTool('Import CSV', 'sheet', () => $('csv').click(), true));
  const name = current ? current.name : view.toLowerCase();
  const toolbar = libraryToolbar(name, actions, draw, { mixed: !kind, extraActions, moreActions });
  section.prepend(toolbar);
  if (current?.type === 'Folder') {
    const nav=element('nav','','project-navigation'), board=renderProjectBoard(current);
    nav.ariaLabel='Folder views';
    function show(mode){
      projectSectionById.set(current.id,mode);
      section.dataset.projectTab=mode;
      for(const tab of nav.children)tab.setAttribute('aria-pressed',String(tab.dataset.mode===mode));
      board.hidden=mode!=='Tasks';toolbar.hidden=mode!=='Files';
      $('collection-actions').hidden=mode!=='Files';
    }
    for(const mode of ['Files','Tasks']){
      const tab=button(mode,()=>show(mode));tab.dataset.mode=mode;nav.append(tab);
    }
    toolbar.before(nav);toolbar.after(board);
    show(projectSectionById.get(current.id)||'Files');
  }
  draw();
}

const previewSelectionByPage=new Map();
const projectSectionById=new Map();
function driveEmptyState(symbol,title,help=''){
  const box=element('span','','drive-empty-state');
  box.append(outlineIcon(symbol),element('strong',title));
  if(help)box.append(element('span',help));
  return box;
}
function drivePreviewBody(file) {
  const body=element('div','','drive-preview-body');
  if(file.sharedDocument || (hasFileRoles(file) && existingSharedId(file))){
    body.append(libraryPreviews.card(file));return body;
  }
  if(file.type==='PDF'){
    const marks=file.content?.annotations || [];
    body.append(element('p',marks.length+' '+(marks.length===1?'annotation':'annotations'),'drive-folder-count'));
    for(const mark of marks.slice(0,4))body.append(element('p','Page '+mark.page+' · '+mark.text));
    return body;
  }
  if(isContainer(file)){
    const children=files.filter(child=>child.parent===file.id && (file.trash?child.trash?.root===file.trash.root:!child.trash));
    const tasks=file.tasks?.length || 0;
    body.append(element('p',children.length+' '+(children.length===1?'item':'items')+' · '+tasks+' '+(tasks===1?'task':'tasks'),'drive-folder-count'));
    if(tasks && !file.trash)body.append(button('View tasks',()=>{
      projectSectionById.set(file.id,'Tasks');openWorkspaceFile(file);
    },'drive-child'));
    if(file.trash){
      const count=files.filter(child=>child.id!==file.id && child.trash?.root===file.id).length;
      body.append(element('p','Restores '+(count+1)+' '+(count?'items':'item')+' to '+driveFolderPath(file.parent,true)+'.','drive-restore-location'));
    }
    for(const child of children){
      const item=file.trash?element('div','','drive-child'):button('',()=>openWorkspaceFile(child),'drive-child');
      item.append(workspaceFileIcon(child.type),element('span',child.name));body.append(item);
    }
    if(!children.length && !tasks)body.append(element('p','Empty folder.'));
  } else if(file.type==='Chat' && Array.isArray(file.content)){
    for(const msg of file.content.slice(-12)){
      const line=element('article','','drive-chat-line');
      line.append(element('small',msg.role==='assistant'?'Scout':(msg.author||'You')),element('p',messageText(msg)));body.append(line);
    }
    if(!body.childElementCount)body.append(element('p','No messages yet.'));
  } else if (file.type==='Doc' && !file.officeBlob && file.content) {
    const doc=documentContent(file);
    doc.className='drive-document';
    for(const link of doc.querySelectorAll('a'))link.removeAttribute('href');
    body.append(doc);
  } else if (file.type==='Note' && noteText(file) && !file.note?.sketch?.length){
    body.append(element('p',noteText(file),'drive-document'));
  } else if (file.type==='Sheet' && file.content && !file.officeBlob && !file.responseSourceForm){
    const sheets=(workbookSheets(file.content)||[]).filter(sheet=>!sheet.hidden);
    const select=element('select');select.ariaLabel='Preview worksheet';
    const scroll=element('div','','drive-sheet-scroll');
    function drawSheet(){
      const sheet=sheets[Number(select.value)||0];
      const rows=sheet?.rows||[];
      const values=rows.slice(0,50).some(row=>row.some(value=>typeof value==='string' && value.startsWith('=')))?evaluateSheet(rows,sheets,sheet.name):rows;
      const table=element('table'), header=table.createTHead().insertRow(), tbody=table.createTBody();
      const width=Math.min(16,Math.max(1,...values.slice(0,50).map(row=>row.length)));
      header.append(element('th'));
      for(let i=0;i<width;i++)header.append(element('th',String.fromCharCode(65+i)));
      for(const [index,row] of values.slice(0,50).entries()){
        const tr=tbody.insertRow();tr.append(element('th',String(index+1)));
        for(let col=0;col<width;col++)tr.append(element('td',String(row[col]??'')));
      }
      scroll.replaceChildren(table);
    }
    sheets.forEach((sheet,i)=>select.add(new Option(sheet.name,String(i))));
    if(sheets.length>1){select.onchange=drawSheet;body.append(select)}
    else if(sheets.length)body.append(element('small',sheets[0].name));
    drawSheet();body.append(scroll);
  } else {
    body.append(libraryPreviews.card(file));
  }
  return body;
}

function driveAncestors(id) {
  const seen=new Set(), ancestors=[];
  while(id && !seen.has(id)){
    seen.add(id);
    const parent=files.find(file=>file.id===id);
    if(!parent)break;
    ancestors.unshift(parent);id=parent.parent;
  }
  return ancestors;
}
function driveFolderPath(id,restoring=false) {
  const chain=driveAncestors(id);
  return ['Space',...(restoring && chain.some(item=>item.trash)?[]:chain.map(item=>item.name))].join(' / ');
}
function workspaceFileTags(file){
  return Array.isArray(file.tags)?file.tags.filter(tag=>typeof tag==='string' && tag.trim()):[];
}
function workspaceTagOptions(records=files){
  const tags=new Map();
  for(const file of records)for(const tag of workspaceFileTags(file)){
    const key=tag.toLocaleLowerCase();
    if(!tags.has(key))tags.set(key,tag);
  }
  return [...tags.values()].sort(libraryCollator.compare);
}
function editWorkspaceTags(id){
  const file=files.find(item=>item.id===id && !item.trash);
  if(!file){workspaceAlert('Save this file before adding tags.');return;}
  const original=workspaceFileTags(file),values=new Map(original.map(tag=>[tag.toLocaleLowerCase(),tag]));
  const known=workspaceTagOptions(files.filter(item=>!item.trash));
  const dialog=$('file-action-dialog'),form=element('form','','drive-tag-form');
  $('file-action-title').textContent='Tags · '+file.name;
  const chips=element('div','','drive-tag-chips'),input=field('Add tag','input','',form),choices=element('datalist');
  choices.id='workspace-tag-choices';input.setAttribute('list',choices.id);input.autocomplete='off';input.placeholder='Tag name';input.maxLength=100;
  for(const label of known)choices.append(new Option(label));
  const info=element('p','','drive-tag-message');info.setAttribute('role','status');
  function draw(){
    chips.replaceChildren();
    for(const [key,label] of values){
      const remove=button('',()=>{values.delete(key);draw();input.focus();});
      remove.ariaLabel='Remove tag '+label;remove.append(element('span',label),outlineIcon('close'));chips.append(remove);
    }
  }
  function add(){
    const label=input.value.trim();
    if(!label)return true;
    const key=label.toLocaleLowerCase();
    if(!values.has(key) && values.size>=40){info.textContent='Use up to 40 tags per file.';return false;}
    values.set(key,known.find(tag=>tag.toLocaleLowerCase()===key) || values.get(key) || label);
    input.value='';info.textContent='';draw();return true;
  }
  input.onkeydown=e=>{if(e.key==='Enter' && input.value.trim()){e.preventDefault();add();}};
  const addButton=button('Add',()=>{if(add())input.focus()});addButton.className='drive-tag-add';
  const line=element('div','','drive-tag-input');input.parentElement.append(line);line.append(input,addButton);
  const buttons=element('div','','actions');buttons.append(element('button','Save tags','primary'),button('Cancel',()=>dialog.close()));
  form.prepend(chips);form.append(choices,info,buttons);
  form.onsubmit=e=>{
    e.preventDefault();if(!add())return;
    const current=files.find(item=>item.id===id && !item.trash);
    if(!current || JSON.stringify(workspaceFileTags(current))!==JSON.stringify(original)){info.textContent='Tags changed. Reopen this file’s tags to edit the latest set.';return;}
    const tags=[...values.values()];
    if(JSON.stringify(tags)===JSON.stringify(original)){dialog.close();return;}
    const write=()=>{
      const updated={...current,tags,updated:Date.now()};
      if(!save(files.map(item=>item.id===id?updated:item)))throw Error('Tags could not be saved.');
      return updated;
    };
    try{
      if(activeEditor?.routeFile?.id===id && activeEditor.updateTags)activeEditor.updateTags(current,write);
      else write();
      dialog.close();
    }catch(error){info.textContent=error.message;}
  };
  $('file-action-body').replaceChildren(form);draw();dialog.showModal();input.focus();
}
function workspaceReferences(file){
  const ids=new Set();
  if(file.type==='Note')for(const id of file.note?.fileIds || [])ids.add(id);
  if(file.type==='Chat' && Array.isArray(file.content))for(const entry of file.content)for(const ref of entry?.links || [])ids.add(ref.id);
  if(file.type==='Chart' && file.content?.source?.sheetId)ids.add(file.content.source.sheetId);
  if(file.type==='Database')for(const field of file.content?.fields || []){
    if(field.type==='relation' && field.target && file.content.records?.some(r=>r.values?.[field.id]))ids.add(field.target);
  }
  if(file.responseSourceForm)ids.add(file.responseSourceForm);
  return ids;
}
function showRelatedWork(file){
  const dialog=$('file-action-dialog'),body=$('file-action-body');
  $('file-action-title').textContent=file.name+' · Related work';body.replaceChildren();
  const links=workspaceReferences(file),live=files.filter(f=>!f.trash && f.id!==file.id);
  function group(label,items){
    if(!items.length)return;
    const section=element('section','','drive-related');section.append(element('h3',label));
    for(const item of items){
      const row=button('',()=>{dialog.close();item.open()});row.append(outlineIcon(item.icon),element('span',item.name));
      if(item.detail)row.append(element('small',item.detail));section.append(row);
    }
    body.append(section);
  }
  const entry=f=>({name:f.name,detail:driveFileKind(f),icon:types[f.type]?.[0] || 'doc',open:()=>openWorkspaceFile(f)});
  group('Linked from here',live.filter(f=>links.has(f.id)).map(entry));
  group('Links to this item',live.filter(f=>workspaceReferences(f).has(file.id)).map(entry));
  const tasks=[];
  for(const folder of files.filter(f=>!f.trash && isContainer(f)))for(const task of folder.tasks||[]){
    if(task.fileId===file.id || task.source?.kind==='file' && task.source.id===file.id)tasks.push({
      name:task.title,detail:folder.name,icon:'form',open:()=>projectTaskDialog(folder,task)
    });
  }
  group('Linked tasks',tasks);
  group('Location',live.filter(f=>f.id===file.parent).map(entry));
  if(isContainer(file))group('Folder contents',live.filter(f=>f.parent===file.id).map(entry));
  if(!body.childElementCount)body.append(element('p','No linked items yet.'));
  if(!dialog.open)dialog.showModal();
}
function driveFileKind(file) {
  return file.type==='Chat'?(file.assistantChat?'Scout conversation':'Workspace chat'):file.type;
}
function isScoutCallChat(file){
  return file.type==='Chat' && file.assistantChat && Array.isArray(file.content) &&
    file.content.some(turn=>turn?.role==='user' && turn.scoutCall===true);
}
function spaceFileType(file,kind){
  const call=isScoutCallChat(file);
  const glyph=call?'callScout':types[file.type]?.[0] || 'doc';
  const label=call?'Call':file.type || kind;
  const type=element('span','','space-file-kind');
  type.title=label;
  type.append(workspaceTabIcon(label,glyph),element('span',label));
  return type;
}
function spaceFilePreview(file){
  const content=file.content;
  let excerpts=[file.officeExcerpt];
  switch(file.type){
    case 'Chat':
      excerpts.push(...libraryPreviews.chatPreviewMessages(file).reverse().map(({text,assistant,attachments})=>{
        if(!text.trim())return attachments.join(' · ');
        if(!assistant || !file.assistantChat)return text;
        const body=element('span');
        appendScoutText(body,text);
        return body.textContent;
      }));
      break;
    case 'Sheet': {
      const rows=libraryPreviews.sheetPreviewValues(file);
      excerpts=[...(rows || []).slice(0,8).filter(Array.isArray)
        .map(row=>row.slice(0,5).filter(cell=>cell!=null && String(cell).trim()).join(' · ')),...excerpts];
      break;
    }
    case 'Slide':
      if(Array.isArray(content?.[0])){
        const [title,body,,right]=content[0];
        excerpts.push(body,right,title);
      }
      break;
    case 'Doc':
      if(typeof content==='string')excerpts.push(content);
      else if(content?.html && !file.officeExcerpt)excerpts.push(documentContent(file).textContent);
      break;
    case 'Note': excerpts.push(noteText(file));break;
    case 'Form': excerpts.push(content?.description);break;
    case 'Chart': excerpts.push(content?.pages?.[0]?.visuals?.[0]?.title,content?.source?.name);break;
    case 'Snippet': excerpts.push(content);break;
  }
  const name=file.name?.trim().toLocaleLowerCase();
  for(const excerpt of excerpts){
    if(typeof excerpt!=='string')continue;
    const preview=excerpt.slice(0,1500).split(/\r?\n/)
      .map(line=>line.replace(/\s+/g,' ').trim())
      .find(line=>line && line.toLocaleLowerCase()!==name);
    if(preview)return preview.length>140 ? preview.slice(0,139).trimEnd()+'…' : preview;
  }
  return 'No preview available';
}
function spaceFileRow(file,open,{stamp=libraryFileTime(file),actions=actionTrigger(file),kind=driveFileKind(file)}={}){
  const row=element('div','','space-file-row');
  const label=file.name || 'Untitled';
  const name=button('',open,'space-file-name');
  name.title=name.ariaLabel=label;
  name.setAttribute('aria-description',kind);
  const type=spaceFileType(file,kind);
  name.append(element('span',label));
  const flags=element('span','','space-file-flags');
  for(const [enabled,description,symbol] of [[file.tabPinned,'Pinned','pin'],[file.starred,'Starred','star']]){
    if(!enabled)continue;
    const flag=element('span');
    flag.setAttribute('role','img');
    flag.title=flag.ariaLabel=description;
    flag.append(outlineIcon(symbol));
    flags.append(flag);
  }
  const labels=workspaceFileTags(file);
  const tags=element('span','','space-file-tags');
  if(labels.length){
    tags.setAttribute('role','img');
    tags.title=tags.ariaLabel=labels.join(', ');
    for(const label of labels.slice(0,3)){
      const dot=element('span','','mail-tag-dot');
      dot.title=label;
      tags.append(dot);
    }
    if(labels.length>3)tags.append(element('span','+'+(labels.length-3)));
  }
  const when=element('time','','space-file-time');
  if(Number.isFinite(stamp) && stamp>0){
    when.textContent=messageListTimestamp(stamp);
    when.title=new Date(stamp).toLocaleString();
    when.dateTime=new Date(stamp).toISOString();
  }
  const metadata=element('div','','space-file-meta');
  const spacePage=isSpaceLibraryPage();
  const markers=spacePage ? element('span','','space-file-markers') : metadata;
  if(flags.childElementCount)markers.append(flags);
  if(labels.length)markers.append(tags);
  if(spacePage){
    if(markers.childElementCount)metadata.append(markers);
    const preview=spaceFilePreview(file);
    const blurb=element('span',preview,'space-file-blurb');
    blurb.title=preview;
    row.append(type,name,blurb,metadata);
    row.addEventListener('click',event=>{
      if(event.defaultPrevented || event.target.closest('button,[popover]'))return;
      name.focus({preventScroll:true});
      open(event);
    });
  }else row.append(name,type,metadata);
  metadata.append(when,actions);
  return {row,name};
}
function spaceFileOptions(name,options){
  const {trigger,panel}=libraryPopup('Actions for '+name,'more');
  trigger.classList.add('space-file-options');
  panel.append(...options);
  panel.addEventListener('click',event=>{
    if(event.target.closest('button') && panel.matches(':popover-open'))panel.hidePopover();
  });
  return [trigger,panel];
}
function browseLibrary(shown,host,flat=false){
  const key=folder||library.spaceSection||view, rail=element('div','','browse-items'),detail=element('section','','browse-detail');
  rail.ariaLabel='File list';detail.ariaLabel='File preview';
  if(flat){host.classList.add('space-library-list');rail.classList.add('space-file-list');}
  const buttons=new Map(), marked=new Set();
  let anchor=0,active,drilled=false;
  function open(file){
    if(file.trash)return restoreFile(file);
    return file.sharedDocument?betaOpenShared(file):openWorkspaceFile(file);
  }
  function back(){
    drilled=false;host.classList.remove('drive-detail-open');sync();buttons.get(active.id)?.focus({preventScroll:true});
  }
  function sync(){
    for(const [id,b] of buttons){
      b.setAttribute('aria-pressed',String(marked.size?marked.has(id):(!flat || drilled) && active.id===id));
      b.tabIndex=Number(id===active.id)-1;
    }
  }
  function inspect(file,drill=false){
    active=file;previewSelectionByPage.set(key,file.id);drilled=drill;host.classList.toggle('drive-detail-open',drill);
    if(flat)host.classList.toggle('space-file-selection',marked.size>1);
    sync();
    const backButton=button('Back to files',back,'drive-list-back');backButton.ariaLabel='Back to files';
    if(marked.size>1){
      detail.style.display = 'block';
      const multi=shown.filter(item=>marked.has(item.id));
      const controls=element('div','','browse-actions');
      if(!multi.some(item=>item.trash || item.sharedDocument)){
        const unstar=multi.every(item=>item.starred);
        controls.append(button(unstar?'Remove stars':'Star selected',()=>save(files.map(item=>marked.has(item.id)?{...item,starred:!unstar}:item))));
      }
      controls.append(button('Clear selection',()=>{marked.clear();inspect(file)}));
      detail.replaceChildren(backButton,element('h1',multi.length+' items selected'),controls);return;
    }
    detail.style.removeProperty('display');
    const path=element('nav','','drive-folder-path');path.ariaLabel='Folder path';
    path.append(button('Space',()=>navigate('Folders')));
    for(const parent of driveAncestors(file.parent)){
      path.append(element('span','/'),parent.trash?element('span',parent.name):button(parent.name,()=>openWorkspaceFile(parent)));
    }
    const controls=element('div','','browse-actions');
    controls.append(button(file.trash?'Restore':'Open '+file.type.toLowerCase(),()=>file.trash?restoreFile(file):open(file)));
    if(!file.sharedDocument)controls.append(actionTrigger(file));
    const head=element('header');head.append(path,controls);
    const meta=element('div','','drive-metadata');
    const kind=driveFileKind(file),stamp=libraryFileTime(file);
    const verb=file.trash?'Deleted':view==='Recent' && libraryPreviews.openedTime(file.id)>=(file.updated||0)?'Opened':'Updated';
    meta.append(outlineIcon(types[file.type]?.[0]||'doc'),element('span',kind),element('span',verb+' '+date.format(stamp)));
    if(file.trash && !isContainer(file))meta.append(element('span','Restores to '+driveFolderPath(file.parent,true)));
    detail.replaceChildren(backButton,head,element('h1',file.name),meta);
    if(workspaceFileTags(file).length){
      const tags=element('div','','drive-tag-chips');tags.ariaLabel='File tags';
      for(const label of workspaceFileTags(file)){
        const tag=button(label,()=>{library.tag=label.toLocaleLowerCase();render()});tag.title='Filter by '+label;tags.append(tag);
      }
      detail.append(tags);
    }
    detail.append(drivePreviewBody(file));
    if(drill && backButton.getClientRects().length)backButton.focus({preventScroll:true});
  }
  function choose(i,event,drill){
    const file=shown[i];
    if(event.shiftKey){
      if(!event.metaKey&&!event.ctrlKey)marked.clear();
      for(const item of shown.slice(Math.min(anchor,i),Math.max(anchor,i)+1))marked.add(item.id);
    }else if(event.metaKey||event.ctrlKey){
      if(!marked.size)marked.add(active.id);
      if(marked.has(file.id))marked.delete(file.id);else marked.add(file.id);
      anchor=i;
    }else{marked.clear();anchor=i}
    if(marked.size===1){const one=shown.find(item=>marked.has(item.id));marked.clear();inspect(one);return}
    inspect(file,drill && !marked.size);
  }
  const collated=library.sort==='az'||library.sort==='za';let last='';
  for(const [i,file] of shown.entries()){
    if(!flat){
      const day=collated?file.name.trim().charAt(0).toLocaleUpperCase():new Date(libraryFileTime(file)).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
      if(day!==last){rail.append(element('small',day));last=day}
    }
    const activate=event=>{
      if(file.trash || event.shiftKey || event.metaKey || event.ctrlKey)return choose(i,event,true);
      previewSelectionByPage.set(key,file.id);
      open(file);
    };
    const {row,name:b}=flat?spaceFileRow(file,activate):{name:button('',activate)};
    if(!flat){
      b.title=file.name;
      b.append(outlineIcon(types[file.type]?.[0]||'doc'),element('span',file.name));
    }
    if(!flat && file.starred)b.append(element('span','★','drive-star'));
    b.onkeydown=e=>{
      if(e.key==='Enter'&&!marked.size && !file.trash){e.preventDefault();open(file);return}
      if((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='a'){
        e.preventDefault();shown.forEach(item=>marked.add(item.id));inspect(file);return;
      }
      const to={ArrowDown:Math.min(i+1,shown.length-1),ArrowUp:Math.max(i-1,0),Home:0,End:shown.length-1}[e.key];
      if(to===undefined)return;
      e.preventDefault();choose(to,e,false);buttons.get(shown[to].id).focus();
    };
    warmOfficeOnIntent(b,file);enableScoutFileDrag(b,file);rail.append(row || b);buttons.set(file.id,b);
  }
  host.onkeydown=e=>{if(e.key==='Escape' && (drilled||marked.size)){e.preventDefault();marked.clear();inspect(active);back()}};
  host.replaceChildren(rail,detail);
  const initial=shown.find(f=>f.id===previewSelectionByPage.get(key))||shown[0];
  anchor=shown.indexOf(initial);
  if(flat){active=initial;sync();}
  else inspect(initial);
}
function libraryFileTime(file) {
  if(file.trash)return file.trash.at;
  return view==='Recent'?Math.max(file.updated||0,libraryPreviews.openedTime(file.id)):file.updated||0;
}

function filterLibraryFiles(source) {
  const term = library.search.trim().toLowerCase();
  const cutoff = library.days ? Date.now() - Number(library.days) * 86400000 : 0;
  const shown = source.filter(file =>
    (!library.starred || file.starred) && (!library.type || file.type === library.type) &&
    (!library.tag || workspaceFileTags(file).some(tag=>tag.toLocaleLowerCase()===library.tag)) &&
    (!library.label || file.note?.labels?.includes(library.label)) && libraryFileTime(file) >= cutoff &&
    (!term || (file.sharedDocument ? file.name.toLowerCase().includes(term) : fileMatchesQuery(file, term)))
  );
  return shown.sort((a, b) => {
    const byName = libraryCollator.compare(a.name, b.name);
    if (library.sort === 'az') return byName;
    if (library.sort === 'za') return -byName;
    const byDate = libraryFileTime(b) - libraryFileTime(a);
    return (library.sort === 'oldest' ? -byDate : byDate) || byName;
  });
}

function libraryFileEntry(file, useGrid, customPreview) {
  const entry = element(useGrid ? 'article' : 'tr', '', useGrid ? 'library-card' : '');
  const stamp = libraryFileTime(file);
  const kind = file.type === 'Chat' ? (file.assistantChat ? 'Scout chat' : 'Workspace chat') : file.type;
  const type = file.sharedDocument ? kind + ' · Shared with you' : kind;
  const when = stamp ? date.format(stamp) : '';
  const actions = useGrid || !file.sharedDocument ? actionTrigger(file) : null;
  const open = button('', () => {
    if (file.trash) showFileMenu(file, actions);
    else if (file.sharedDocument) betaOpenShared(file);
    else openWorkspaceFile(file);
  }, useGrid ? 'library-card-open' : 'flat file-name');
  open.setAttribute('aria-label', file.type === 'Chat' ? file.name + ' · ' + kind : file.name);
  warmOfficeOnIntent(entry,file);
  enableScoutFileDrag(entry,file);
  const nameLabel = element('span', file.name, 'library-filename');
  if(useGrid && isSpaceLibraryPage()){
    entry.classList.add('space-grid-card');
    open.title=file.name;
    open.append(nameLabel);
    const header=element('div','','library-card-header');
    header.append(open,actions);
    const details=element('div','','space-grid-details');
    details.append(spaceFileType(file,kind));
    if(stamp){
      const time=element('time',messageListTimestamp(stamp));
      time.dateTime=new Date(stamp).toISOString();
      time.title=new Date(stamp).toLocaleString();
      details.append(time);
    }
    entry.append(customPreview || libraryPreviews.card(file),header,details);
    return entry;
  }
  if(['Recent','Starred','Trash'].includes(view)){const parents=[],seen=new Set();let at=file.parent;while(at&&!seen.has(at)){seen.add(at);const p=files.find(f=>f.id===at);if(!p)break;parents.unshift(p.name);at=p.parent}const place=['Space',...parents].join(' / ');nameLabel.append(element('small',view==='Trash'?'Deleted '+date.format(file.trash.at)+' · '+place:place,'file-location'))}
  const preview = view === 'Chats' && file.assistantChat && file.content.at(-1);
  if (useGrid) {
    if (file.type === 'Chat') nameLabel.append(element('small', kind, 'file-location'));
    open.title = file.name;
    open.append(icon(file.type), nameLabel);
    const header = element('div', '', 'library-card-header');
    header.append(open, actions);
    entry.append(header, customPreview || libraryPreviews.card(file), libraryPreviews.footer(file));
  } else {
    open.append(icon(file.type),nameLabel);
    const name = element('td'), tools = element('td', '', 'actions-cell');
    name.append(open);
    if (preview) name.append(element('small', messageText(preview).replace(/\s+/g,' ').slice(0,120), 'chat-preview'));
    if (actions) tools.append(actions);
    entry.append(name, element('td', type), element('td', when), tools);
  }
  return entry;
}

function libraryPopup(label, glyph, align = 'end') {
  const trigger = element('button', '', 'library-button');
  trigger.type = 'button';
  if (glyph === 'more') trigger.classList.add('toolbar-more');
  trigger.title = label;
  trigger.setAttribute('aria-label', label);
  trigger.append(typeof glyph === 'string' ? outlineIcon(glyph) : glyph);
  const panel = element('div', '', 'library-popup');
  panel.popover = 'auto';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', label);
  trigger.popoverTargetElement = panel;
  panel.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const anchor=event.source || trigger;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(214, window.innerWidth - 16);
    panel.style.width = width + 'px';
    panel.style.left = Math.max(8, Math.min(align === 'start' || anchor!==trigger ? rect.left : rect.right - width, window.innerWidth - width - 8)) + 'px';
    const below = window.innerHeight - rect.bottom;
    const above = below < 260 && rect.top > below;
    panel.style.top = above ? 'auto' : rect.bottom + 5 + 'px';
    panel.style.bottom = above ? window.innerHeight - rect.top + 5 + 'px' : 'auto';
    panel.style.maxHeight = Math.max(64, (above ? rect.top : below) - 13) + 'px';
  });
  return {trigger, panel};
}

function recordViewButtons(page, container) {
  const key = 'synchronous.libraryView.' + page;
  const controls = ['list', 'grid'].map(layout => {
    const grid = layout === 'grid';
    return ribbonTool(grid ? 'Grid view' : 'List view', grid ? 'libraryGrid' : 'libraryList', () => {
      select(layout);
      workspaceStorage.setItem(key, layout);container.dispatchEvent(new Event("record-layout"));
    });
  });
  function select(layout) {
    container.classList.toggle('record-grid', layout === 'grid');
    controls.forEach((control, index) => control.setAttribute('aria-pressed', String(index === Number(layout === 'grid'))));
  }
  select(workspaceStorage.getItem(key) || 'list');
  return controls;
}

function toolbarMore(label, actions) {
  const {trigger, panel} = libraryPopup(label, 'more');
  for (const [title, run] of actions) {
    panel.append(button(title, () => {
      panel.hidePopover();
      run();
    }));
  }
  return [trigger, panel];
}

let fileSearchSequence = 0;
function pageSearchToggle(searchRow) {
  const search = searchRow.querySelector('input[type=search]');
  searchRow.classList.add('page-search-row');
  searchRow.id = 'file-library-search-' + ++fileSearchSequence;
  searchRow.hidden = !search.value;
  const searchToggle = ribbonTool(search.placeholder, 'find', () => setSearchOpen(searchRow.hidden));
  searchToggle.setAttribute('aria-controls', searchRow.id);
  searchToggle.setAttribute('aria-expanded', String(!searchRow.hidden));
  function setSearchOpen(open) {
    searchRow.hidden = !open;
    searchToggle.setAttribute('aria-expanded', String(open));
    if (open) search.focus();
    else {
      searchToggle.focus();
      if (search.value) {
        search.value = '';
        search.dispatchEvent(new Event('input', {bubbles:true}));
        if (searchRow.matches('form')) searchRow.requestSubmit();
      }
    }
  }
  search.onkeydown = event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (searchToggle.hidden) {
      search.value = '';
      search.dispatchEvent(new Event('input', {bubbles:true}));
      if (searchRow.matches('form')) searchRow.requestSubmit();
    } else setSearchOpen(false);
  };
  return searchToggle;
}

function fitPageSearch(toolbar, toggle, row) {
  const inlineSearchWidth = 420;
  let inline;
  const resize = new ResizeObserver(([entry]) => {
    if (!entry.contentRect.width) return;
    const wide = toolbar.closest('main').clientWidth >= inlineSearchWidth;
    if (wide === inline) return;
    inline = wide;
    const focused = row.contains(document.activeElement);
    if (wide) toggle.before(row);
    else toolbar.after(row);
    row.hidden = !wide && !focused && !row.querySelector('input').value;
    toggle.hidden = wide;
    toggle.setAttribute('aria-expanded', String(!row.hidden));
    if (focused) row.querySelector('input').focus({preventScroll:true});
  });
  resize.observe(toolbar);
}

function placePageSearch(toolbar) {
  const row = toolbar.querySelector('.library-search, .catalog-search, .account-search');
  const toggle = pageSearchToggle(row);
  if (toolbar.matches('.catalog-toolbar')) toggle.className = 'icon-button';
  row.replaceWith(toggle);
  toolbar.after(row);
  if(!toolbar.matches('.catalog-toolbar'))fitPageSearch(toolbar,toggle,row);
  return toggle;
}

function renderSpaceFilterMenu(panel,fields){
  panel.classList.add('space-filter-menu');
  fields.hidden=true;
  const overview=element('div','','space-filter-screen');
  const choices=element('div','','space-filter-screen');
  choices.hidden=true;
  panel.append(fields,overview,choices);
  const sync=[];
  let returnButton;
  function selected(button,pressed){button.setAttribute('aria-pressed',String(pressed));}
  function refresh(){sync.forEach(update=>update());}
  function goBack(){
    choices.hidden=true;
    overview.hidden=false;
    panel.scrollTop=0;
    returnButton?.focus({preventScroll:true});
  }
  function optionButton(select,option,after){
    const choice=button(option.text,()=>{
      if(select.value!==option.value){
        select.value=option.value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
      }
      refresh();
      after?.();
    });
    selected(choice,option.selected);
    return choice;
  }
  const sort=fields.querySelector('select[data-space-sort]');
  const sorting=element('div','','space-filter-group');
  sorting.setAttribute('role','group');
  sorting.ariaLabel=sort.ariaLabel;
  sorting.append(element('div',sort.ariaLabel,'space-filter-caption'));
  for(const option of sort.options){
    const choice=optionButton(sort,option);
    sorting.append(choice);
    sync.push(()=>selected(choice,option.selected));
  }
  overview.append(sorting);
  const filters=element('div','','space-filter-group');
  for(const select of fields.querySelectorAll('select:not([data-space-sort])')){
    const label=select.ariaLabel;
    const value=element('span','','space-filter-value');
    const control=button('',()=>{
      returnButton=control;
      const back=button('',goBack,'space-filter-back');
      back.ariaLabel='Back to sort and filters';
      back.append(outlineIcon('chevronDown'),element('span',label));
      const options=Array.from(select.options,option=>optionButton(select,option,goBack));
      choices.replaceChildren(back,...options);
      overview.hidden=true;
      choices.hidden=false;
      panel.scrollTop=0;
      back.focus({preventScroll:true});
    },'space-filter-field');
    control.append(element('span',label),value,outlineIcon('chevronDown'));
    filters.append(control);
    sync.push(()=>{value.textContent=select.selectedOptions[0]?.text || '';});
  }
  const reset=fields.querySelector('button');
  if(reset){
    filters.append(reset);
    reset.classList.add('space-filter-reset');
    reset.addEventListener('click',()=>{
      refresh();
      sorting.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    });
  }
  if(filters.childElementCount)overview.append(filters);
  panel.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    choices.hidden=true;
    overview.hidden=false;
    panel.scrollTop=0;
    refresh();
  });
  panel.addEventListener('keydown',event=>{
    if(event.key!=='Escape' || choices.hidden)return;
    event.preventDefault();
    goBack();
  });
  refresh();
}

function spaceToolbarMenus(bar,search,more,menu,filters,layouts){
  const spacePage=isSpaceLibraryPage();
  bar.classList.toggle('space-list-toolbar',spacePage);
  const create=libraryPopup('New','plus');
  create.trigger.classList.add('space-new');
  create.trigger.append(element('span','New'),outlineIcon('chevronDown'));
  for(const type of ['Chat','Folder','Doc','Slide','Sheet','Chart','Note','Form','Drawing']){
    const option=button(type,()=>{
      create.panel.hidePopover();
      $('new-menu').querySelector('[data-create-type="'+type+'"]').click();
    });
    warmOfficeOnIntent(option,{type});
    create.panel.append(option);
  }
  create.panel.append(button('Import',()=>{create.panel.hidePopover();chooseWorkspaceImport();}));
  const filter=libraryPopup('Filter files','filter');
  if(spacePage)renderSpaceFilterMenu(filter.panel,filters);
  else {
    filter.panel.classList.add('drive-options-menu');
    filter.panel.append(filters);
  }
  const viewMenu=libraryPopup('View options','libraryList');
  viewMenu.panel.classList.add('drive-options-menu');
  viewMenu.panel.append(layouts);
  layouts.addEventListener('click',event=>{if(event.target.closest('button'))viewMenu.panel.hidePopover();});
  bar.append(create.trigger,create.panel,search,filter.trigger,filter.panel,viewMenu.trigger,viewMenu.panel,more,menu);
}

function libraryToolbar(name, actions, draw, {mixed = false, labels = null, extraActions = [], moreActions = []} = {}) {
  const bar = element('div', '', 'library-toolbar file-library-toolbar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Library controls');
  const search = element('input');
  search.type = 'search';
  search.placeholder = 'Search ' + name;
  search.setAttribute('aria-label', search.placeholder);
  search.value = library.search;
  search.oninput = () => { library.search = search.value; draw(); };
  const searchRow = toolbarSearch(search);
  const searchToggle = pageSearchToggle(searchRow);
  bar.append(searchToggle);
  const [more, menu] = toolbarMore('More file actions', moreActions);
  const options=element('div','','drive-view-options');
  function chooseLayout(layout){
    library.layout=layout;
    try { workspaceStorage.setItem('synchronous.libraryView.' + view, layout); } catch {}
    update();
    workspaceNavigation.remember();
    if(menu.matches(':popover-open'))menu.hidePopover();
  }
  const layouts=element('div','','drive-view-options');
  const viewButtons = ['list','grid'].map((layout,i)=>{
    const label=i?'Grid view':'List view';
    const item=ribbonTool(label,i?'libraryGrid':'libraryList',()=>chooseLayout(layout),true);
    item.classList.remove('toolbar-group-start');layouts.append(item);return item;
  });
  function selectField(title,choices,key){
    const field=element('label',title,'drive-view-field'),select=element('select');
    for(const [value,text] of choices)select.add(new Option(text,value));
    select.ariaLabel=title;select.value=library[key];
    if(select.selectedIndex<0){select.selectedIndex=0;library[key]=select.value}
    select.onchange=()=>{library[key]=select.value;update()};
    field.append(select);options.append(field);return select;
  }
  selectField('Sort files',librarySorts,'sort').dataset.spaceSort='';
  const filters=[];
  if(mixed)filters.push(['type',selectField('File type',[['','All types'],...Object.keys(types).map(type=>[type,type])],'type')]);
  const fileTags=workspaceTagOptions(files.filter(file=>view==='Trash'?file.trash:!file.trash));
  if(fileTags.length || library.tag)filters.push(['tag',selectField('Filter by tag',[['','All tags'],...fileTags.map(tag=>[tag.toLocaleLowerCase(),tag])],'tag')]);
  if(labels)filters.push(['label',selectField('Filter notes by label',[['','All labels'],...labels.map(label=>[label,label])],'label')]);
  filters.push(['days',selectField(view==='Trash'?'Deleted':view==='Recent'?'Opened or updated':'Last updated',[['','Any time'],['1','Past 24 hours'],['7','Past 7 days'],['30','Past 30 days']],'days')]);
  const star=element('input');
  if(isSpaceLibraryPage())library.starred=false;
  else if(view!=='Starred' && view!=='Trash'){
    star.type='checkbox';star.checked=library.starred;
    star.onchange=()=>{library.starred=star.checked;update()};
    const label=element('label','','drive-view-check');label.append(star,'Starred only');options.append(label);
  }
  const reset=button('Clear filters',()=>{
    for(const [key,select] of filters)library[key]=select.value='';
    library.starred=star.checked=false;update();
  });
  options.append(reset);menu.classList.add('drive-options-menu');
  function syncControls(){
    reset.disabled=!(library.starred || library.days || library.type || library.label || library.tag);
    viewButtons.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(libraryView()===(i?'grid':'list'))));
  }
  function update(){syncControls();draw()}
  for (const action of [...actions, ...extraActions]) {
    if (action.matches('button')) {
      action.textContent = action.title;
      action.classList.remove('ribbon-tool', 'library-button');
      action.addEventListener('click', () => {
        if (!action.popoverTargetElement) menu.hidePopover();
      }, { capture: true });
    }
    menu.append(action);
  }
  bar.classList.add('drive-controls');
  spaceToolbarMenus(bar,searchToggle,more,menu,options,layouts);
  syncControls();
  const group = element('div', '', 'file-library-controls');
  $('collection-actions').replaceChildren(bar);
  group.append(searchRow);
  return group;
}

function create(type, name, content) {
  if(type==='Project'||type==='Space')type='Folder';
  name ??= 'Untitled '+type.toLowerCase();
  return {
    id: crypto.randomUUID(), name, type, content: content ?? (type === 'Database' ? newBriqDatabase() : type === 'Chart' ? newChartReport() : ({
      Sheet: Array.from({length: 8}, () => Array(5).fill('')), Slide: [['', '']], Form: { description: '', questions: [] }, Chat: []
    }[type] ?? '')),
    updated: Date.now(), starred: false, parent: folder
  };
}
function field(label, tag, value, parent) {
  const wrapper = element('label', label);
  const input = element(tag);
  input.setAttribute('aria-label', label);
  input.value = value;
  wrapper.append(input);
  parent.append(wrapper);
  return input;
}
let activeEditor;
const autosaveKey = 'synchronous.officeAutosave';
const autosaveDelay = 1500;
function autosaveEnabled() { return $('office-autosave').checked; }
function applyAutosave(enabled) {
  $('office-autosave').checked = enabled;
  for (const control of document.querySelectorAll('.autosave-switch:not(:disabled)')) {
    control.setAttribute('aria-checked', String(enabled));
  }
  window.dispatchEvent(new Event('workspace-autosave-change'));
  activeEditor?.scheduleSave?.();
}
function setAutosave(enabled) {
  try { workspaceStorage.setItem(autosaveKey, String(enabled)); }
  catch {
    applyAutosave(workspaceStorage.getItem(autosaveKey) !== 'false');
    workspaceAlert('The autosave preference could not be saved.');
    return;
  }
  applyAutosave(enabled);
}
function autosaveSwitch(shared = false) {
  const control = button('Autosave', () => setAutosave(!autosaveEnabled()), 'autosave-switch');
  const track=element('span','','appearance-track');
  track.setAttribute('aria-hidden','true');
  control.append(track);
  control.setAttribute('role','switch');
  control.setAttribute('aria-checked',String(shared || autosaveEnabled()));
  control.disabled = shared;
  control.title = shared ? 'Autosave is always on for collaborative documents' : 'Automatically save edits in workspace editors';
  return control;
}
function closeEditor(resume, onStay) {
  if (!activeEditor) return true;
  workspaceNavigation.remember();
  const editor=activeEditor;
  if (typeof resume==='function') {
    editor.afterClose=resume;
    editor.onStay=onStay;
  }
  function stayed() {
    editor.closing=false;
    editor.afterClose=undefined;
    const notify=editor.onStay;
    editor.onStay=undefined;
    notify?.();
  }
  if (editor.closing) return false;
  if(editor.saveBeforeLeave && !editor.closeConfirmed){
    const pending=editor.saveBeforeLeave();
    if(pending){
      editor.closing=true;
      pending.then(allowClose=>{
        if(activeEditor!==editor)return;
        if(allowClose===false){stayed();return;}
        editor.closeConfirmed=true;editor.closing=false;
        if(closeEditor())editor.afterClose?.();
      },stayed);
      return false;
    }
  }
  if (activeEditor.busy?.()) { stayed(); return false; }
  if (!editor.closeConfirmed && editor.dirty()) {
    editor.closing = true;
    workspaceConfirm('Discard unsaved changes?', 'Discard').then(discard => {
      editor.closing = false;
      if (!discard || activeEditor !== editor) { stayed(); return; }
      editor.closeConfirmed = true;
      if (closeEditor()) editor.afterClose?.();
    });
    return false;
  }
  const trigger = activeEditor.trigger;
  activeEditor.dispose?.();
  activeEditor = undefined;
  syncSidebarSelection();
  $('file-path').replaceChildren();
  $('file-path').hidden = true;
  $('workspace-path').hidden = false;
  refreshAssistantContext();
  $('editor').hidden = true;
  $('editor').closest('main').classList.remove('full-height-editor');
  $('workspace-content').hidden = false;
  restoreSidebar();
  if (trigger?.isConnected) trigger.focus({preventScroll:true});
  workspaceNavigation.changed();
  scheduleWorkspacePreload();
  return true;
}

// Reuse the file actions and editor commands so both rows stay in sync.
function editorBars(surface, toolbar, actions, type) {
  const header=element('header','','file-bars');
  const menus=element('div','','file-bar-menus');
  menus.setAttribute('role','group');
  menus.ariaLabel=type+' menus';
  const fileButton=element('button','File');
  fileButton.type='button';
  if(actions){
    fileButton.popoverTargetElement=actions.querySelector('.editor-command-menu');
    menus.append(fileButton);
  }
  toolbar.before(header);
  header.append(menus,toolbar);
  function menu(label,items){
    const {trigger,panel}=libraryPopup(label,'more','start');
    trigger.className='';
    trigger.textContent=label;
    for(const [title,run] of items){
      const item=button(title,()=>{panel.hidePopover();run()});
      panel.append(item);
    }
    menus.append(trigger,panel);
    return trigger;
  }
  const commands=buttons=>Array.from(buttons,b=>[b.ariaLabel||b.textContent,()=>b.click()]);
  if(type==='Whiteboard'){
    const buttons=[...toolbar.querySelectorAll('button')];
    const names=(...labels)=>commands(buttons.filter(b=>labels.includes(b.textContent)));
    menu('File',names('All boards','Export PNG','Export SVG'));
    menu('Edit',names('Move','Erase'));
    menu('View',names('Pan','Reset view'));
    menu('Insert',names('Note','Rectangle','Ellipse','Line','Arrow','Pen'));
    return;
  }
  if(type==='Database'){
    const search=toolbar.querySelector('input');
    menu('Edit',[['Find a record',()=>search.focus()],['Clear search',()=>{search.value='';search.dispatchEvent(new Event('input'))}]]);
    menu('View',[...toolbar.querySelectorAll('.db-tabs button')].map((b,i)=>[b.textContent,()=>toolbar.querySelectorAll('.db-tabs button')[i].click()]));
    menu('Insert',commands(toolbar.querySelectorAll('.db-actions button')));
    return;
  }
  if(type==='PDF'){
    const items=commands(toolbar.querySelectorAll('button'));
    menu('Edit',items.filter(([label])=>/Find|Copy/.test(label)));
    menu('View',items.filter(([label])=>/Previous|Next|Annotations/.test(label)));
    menu('Insert',items.filter(([label])=>/Highlight|Add page/.test(label)));
    return;
  }
  if(type==='Form'){
    const modes=commands(toolbar.querySelectorAll('[data-form-mode]'));
    menu('Edit',modes.slice(0,1));
    menu('View',modes.slice(1));
    menu('Insert',commands(toolbar.querySelectorAll('.ribbon-tool')));
    return;
  }
  if(type==='Snippet'){
    const input=surface.querySelector('.snippet-editor');
    const edit=cmd=>()=>{input.focus();document.execCommand(cmd)};
    const wrap=()=>{input.wrap=input.wrap==='off'?'soft':'off';toggle.ariaPressed=String(input.wrap==='soft')};
    const toggle=button('Wrap lines',wrap);
    toggle.ariaPressed='true';
    const select=()=>{input.focus();input.select()};
    const tools=element('div','','file-bar-tools');
    tools.append(ribbonTool('Undo','undo',edit('undo')),ribbonTool('Redo','redo',edit('redo')),toggle,button('Select all',select));
    toolbar.append(tools);
    menu('Edit',[['Undo',edit('undo')],['Redo',edit('redo')],['Select all',select]]);
    menu('View',[['Toggle line wrapping',wrap]]);
    return;
  }
  if(type==='Chart'){
    // A report rebuilds its available commands whenever the data or selection changes.
    function update(){
      menus.replaceChildren(fileButton);
      for(const group of ['Edit','View','Insert','Data','Export']){
        const items=[...toolbar.querySelectorAll('[data-report-menu="'+group+'"]')];
        if(!items.length)continue;
        const trigger=menu(group,items.map(item=>[item.ariaLabel,()=>item.click()]));
        [...trigger.popoverTargetElement.children].forEach((button,i)=>button.disabled=items[i].disabled);
      }
    }
    update();
    new MutationObserver(update).observe(toolbar.querySelector('.report-tools'),{childList:true});
    return;
  }
  const note=type==='Note';
  const text=surface.querySelector(note?'.note-writing-area':'.comm-chat-box textarea');
  const focus=()=>{
    if(note && text.hidden)surface.querySelector('.comm-note-modes button').click();
    text.focus();
  };
  const edit=command=>()=>{focus();document.execCommand(command)};
  const insert=value=>()=>{
    focus();
    const content=typeof value==='function'?value():value;
    if(!document.execCommand('insertText',false,content))insertText(text,content);
  };
  const date=insert(()=>new Date().toLocaleDateString());
  const attach=()=>surface.querySelector('.comm-chat-controls button').click();
  const undo=edit('undo'),redo=edit('redo');
  menu('Edit',[['Undo',undo],['Redo',redo],['Select all',()=>{focus();text.select()}]]);
  const tools=element('div','','file-bar-tools');
  toolbar.prepend(tools);
  tools.append(ribbonTool('Undo','undo',undo),ribbonTool('Redo','redo',redo));
  if(note){
    const modes=surface.querySelector('.comm-note-modes');
    const sketch=surface.querySelector('.note-sketch');
    const props=surface.querySelector('.comm-note-properties');
    const reveal=block=>()=>{block.open=true;block.scrollIntoView({block:'center'})};
    menu('View',[['Write',focus],['Read',()=>modes.lastElementChild.click()],['Properties',reveal(props)]]);
    const original=surface.querySelector('.comm-note-tools .library-popup');
    menu('Insert',[...[...original.children].map(item=>[item.textContent,()=>item.click()]),['Sketch',reveal(sketch)]]);
    const prefix=value=>()=>{
      focus();
      const start=text.value.slice(0,text.selectionStart).lastIndexOf('\n')+1;
      const marker=text.value.slice(start).match(/^(?:#{1,4}|[-*•]|\d+[.)])\s+/)?.[0]||'';
      text.setSelectionRange(start,start+marker.length);
      insert(marker===value?'':value)();
    };
    const formats=[['Heading',prefix('# ')],['Subheading',prefix('## ')],['Bullet list',prefix('• ')],['Numbered list',prefix('1. ')]];
    menu('Format',formats);
    for(const [i,[title,action]] of formats.entries()){
      const tool=button(['H1','H2','• List','1. List'][i],action);
      tool.title=tool.ariaLabel=title;tools.append(tool);
    }
  }else{
    const history=surface.querySelector('.comm-chat-history');
    const latest=()=>text.scrollIntoView({block:'center'});
    menu('View',[['First message',()=>history.firstElementChild?.scrollIntoView({block:'center'})],['Latest message',latest],['Message draft',focus]]);
    menu('Insert',[['Attach workspace file',attach],['Date',date],['Bullet',insert('• ')]]);
    tools.append(ribbonTool('Attach file','link',attach),ribbonTool('Insert date','calendar',date),button('• List',insert('• ')),button('Latest',latest));
  }
}

function openWorkspaceFile(file, isNew = false, options = {}) {
  if (file.type === 'Chat' && isNew && options.blank) return openScoutHome();
  if(file.type==='PDF' && !file.officeBlob) return choosePdfImport();
  if(!isNew && !options.sharedReady && hasFileRoles(file)){
    const link=existingSharedId(file);
    if(link)return openSharedFile(link);
  }
  if (file.type === 'Chat' && file.assistantChat) return openScoutHome(file.id,{spaceSidebar:options.spaceSidebar || spaceSidebarState()});
  const linkedResponses=file.type==='Sheet' && Boolean(file.responseSourceForm);
  if (location.protocol === 'file:' && nativeExport[file.type] && !file.officeBlob && !linkedResponses) {
    if (closeEditor(() => transferLocalOfficeFile(file))) transferLocalOfficeFile(file);
    return;
  }
  if (file.officeBlob && file.type!=='PDF' && !canRunOffice) {
    workspaceConfirm('This file needs the Synchronous local server for editing. Download the saved file?', 'Download')
      .then(download => { if (download) downloadSavedOfficeFile(file); });
    return;
  }
  if (nativeExport[file.type] && !linkedResponses && !canRunOffice) {
    workspaceAlert('The full editor requires an isolated browser tab. Open the workspace directly over HTTPS or run its local server.');
    return;
  }
  if (isContainer(file) && !isNew) return navigate('Home', file.id);
  if(window.openPersistentFileTab?.(file,isNew,options))return;
  if (!closeEditor(()=>openWorkspaceFile(file,isNew,options))) return;
  libraryPreviews.recordOpen(file.id);
  rememberLocalOfficeFile(file);
  const trigger = document.activeElement;
  const body = $('editor-body');
  const form = element('form', '', 'editor-form');
  form.id = 'active-file-form';
  form.tabIndex=-1;
  const name = element('input');
  name.value = file.name;
  name.required = true;
  name.pattern = '.*\\S.*';
  name.title = 'Rename file';
  name.setAttribute('aria-label', 'File name');
  name.setAttribute('form', form.id);
  name.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    if(name.reportValidity()){
      form.requestSubmit();
      name.blur();
    }
  });
  const path = $('file-path');
  const back=button('',()=>{
    if(workspaceNavigation.canStep(-1))workspaceNavigation.step(-1);
    else if(window.name==='briq-split-tab' && window.parent.closeFileEditorTab?.(window.frameElement))return;
    else if(closeEditor(()=>render()))render();
  },'editor-back');
  back.title=back.ariaLabel='Back from file';
  back.append(outlineIcon('back'));
  path.replaceChildren(back,name);
  path.hidden = false;
  $('workspace-path').hidden = true;
  const savedMessage=window.betaAccount?'Saved to your account':'Saved';
  const status = element('span', isNew ? 'Unsaved' : savedMessage, 'sr-only');
  status.setAttribute('role','status');
  const submit = ribbonTool('Save', 'save', () => form.requestSubmit());
  submit.title = 'Save · ' + status.textContent;
  let readFile;
  const download = ribbonTool('Export', 'export', () => {
    if (!useOffice && name.reportValidity()) exportSynchronousFile(readFile());
  });
  const actions = element('div', '', 'editor-file-actions');
  actions.setAttribute('role','group');
  actions.setAttribute('aria-label','File actions');
  const useOffice = canRunOffice && file.type!=='PDF' && !linkedResponses && (file.officeBlob || nativeExport[file.type]);
  const editableFile = !isContainer(file);
  if (editableFile) actions.append(autosaveSwitch(Boolean(useOffice && window.betaAccount)));
  actions.append(submit, download, status);
  let insertChart;
  if(['Doc','Slide'].includes(file.type) && location.protocol!=='file:' && (!file.officeExtension || file.officeExtension===officeDefaults[file.type])) {
    insertChart=ribbonTool('Insert workspace chart','chart',()=>chooseChartForEditor(activeEditor));
    insertChart.disabled=Boolean(useOffice);actions.append(insertChart);
  }
  if(!file.sharedDocument)actions.append(ribbonTool('Edit tags','tag',()=>editWorkspaceTags(file.id)));
  if(!isNew && !isContainer(file))actions.append(ribbonTool('Related work','link',()=>showRelatedWork(files.find(f=>f.id===file.id) || file)));
  if (file.type==='PDF') actions.append(ribbonTool('Download original PDF','export',()=>downloadSavedOfficeFile({...file,name:name.value.trim()||file.name})));
  if ((workspaceHasServer || hasFileRoles(file)) && !['PDF','Database','Snippet'].includes(file.type)) actions.append(ribbonTool('Share saved version','link',() => {
    const savedFile=files.find(f=>f.id===file.id && !f.trash);
    if (!savedFile || activeEditor?.dirty()) {
      workspaceAlert('Save your edits before sharing this version.');return;
    }
    manageShare(savedFile);
  }));
  if(!linkedResponses){
    const {trigger,panel}=libraryPopup('File options','more');
    trigger.classList.add('editor-file-menu');
    panel.classList.add('editor-command-menu');
    for(const control of [...actions.children]){
      if(control===status)continue;
      if(!control.classList.contains('autosave-switch')){
        control.append(element('span',control.getAttribute('aria-label') || control.title));
        control.addEventListener('click',()=>panel.hidePopover(),{capture:true});
      }
      panel.append(control);
    }
    status.className='editor-save-state';
    actions.append(trigger,panel);
    const sharedSession=sharedEditingSessions.get(file.id);
    if(sharedSession)showSharedFileControls(file,sharedSession,actions);
  }
  const surface = element('div', '', 'editor-surface');
  form.append(surface);
  body.replaceChildren(form);
  if(linkedResponses){
    actions.replaceChildren();
    name.readOnly=true;
    activeEditor={type:file.type,trigger,form,readFile:()=>file,isNew:()=>false,dirty:()=>false,
      dispose:linkedResponseSheet(file,surface,actions)};
    showFileEditor(form,file,options.spaceSidebar);
    return;
  }
  if (useOffice) {
    try {
      activeEditor = (window.betaAccount ? mountHostedOffice : mountOfficeFile)(file, isNew, { form, surface, name, actions, submit, download, insertChart, trigger, status, blank: options.blank, csv: options.csv, drawingSource: options.drawingSource, sharedSource:options.sharedSource });
    } catch (error) {
      actions.remove();
      path.replaceChildren();
      path.hidden = true;
      $('workspace-path').hidden = false;
      body.replaceChildren();
      throw error;
    }
    showFileEditor(window.betaAccount && isNew ? name : form,file,options.spaceSidebar);
    return;
  }
  let content = () => file.content;
  let afterSave,dispose;
  let metadata = () => ({});
  if (file.type === 'Database') {
    content = buildDatabaseEditor(file, surface);
  } else if (file.type === 'Snippet') {
    const text = element('textarea','','snippet-editor');
    text.setAttribute('aria-label','Snippet text');
    text.placeholder='Write reusable text…';text.value=file.content;
    surface.append(text);content=()=>text.value;
  } else if (file.type === 'Chart') {
    const editor = chartEditor(file, surface, options);
    content = editor.content;
    dispose = editor.dispose;
  } else if (file.type === 'Chat') {
    const editor=chatEditor(file,surface,form);
    content=editor.content;
    metadata=editor.metadata;
    afterSave=editor.afterSave;dispose=editor.dispose;
  } else if (file.type === 'PDF') {
    const reader=openPdfReader(file,surface,form);content=reader.content;dispose=reader.dispose;
  } else if (file.type === 'Form') {
    content = formEditor(file,surface,form,name);
  } else if (file.type === 'Note') {
    const editor = buildNoteEditor(file, surface);
    content = editor.content;
    metadata = () => ({ note: editor.metadata() });
  }
  let toolbar = surface.querySelector('.document-toolbar, .app-ribbon');
  if (!toolbar) {
    toolbar = element('div','','app-ribbon');
    surface.prepend(toolbar);
  }
  document.querySelector('.top-actions').before(actions);
  const localTools={Note:'.comm-note-tools',Database:'.db-tools'};
  if(!isContainer(file)) editorBars(surface,localTools[file.type]?surface.querySelector(localTools[file.type]):toolbar,actions,file.type);
  if(!toolbar.childElementCount)toolbar.hidden=true;
  readFile = () => ({ ...file, name: name.value.trim(), content: content(), ...metadata() });
  const snapshot = () => JSON.stringify([name.value, content(), metadata()]);
  let saved = snapshot();
  let autosaveTimer, accountSave;
  const dirty = () => saved !== snapshot();
  function showStatus(message) {
    status.textContent = message;
    submit.title = 'Save · ' + message;
    submit.classList.toggle('unsaved', message !== savedMessage);
  }
  showStatus(status.textContent);
  function scheduleSave() {
    clearTimeout(autosaveTimer);
    if (!editableFile) return;
    autosaveTimer = setTimeout(() => {
      if (!dirty()) {
        if (!accountSave) showStatus(isNew ? 'Unsaved' : savedMessage);
      } else if (autosaveEnabled() && name.validity.valid) persist();
    }, autosaveDelay);
  }
  function markDirty() {
    // Read and serialize the editor after typing pauses, especially for large workbooks.
    showStatus('Unsaved changes');
    scheduleSave();
  }
  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);
  name.addEventListener('input', markDirty);
  function persist() {
    clearTimeout(autosaveTimer);
    if (!name.reportValidity()) return false;
    const latest = files.find(item => item.id === file.id);
    if (!isNew && JSON.stringify(file) !== JSON.stringify(latest)) {
      showStatus('Save conflict');
      workspaceAlert('This file changed in another tab. Export your edits before reopening the latest version.');
      return false;
    }
    const updated = { ...structuredClone(readFile()), updated: Date.now() };
    const next = isNew ? [...files, updated] : files.map(item => item.id === file.id ? updated : item);
    if (!save(withResponseTasks(latest, updated, next))) {
      showStatus('Could not save changes');
      return false;
    }
    const openContainer = isNew && isContainer(file);
    isNew = false;
    file = updated;
    afterSave?.();
    saved = snapshot();
    if (window.betaAccount) {
      showStatus('Saving to your account…');
      const writing = accountSave = betaFlush();
      writing.then(() => {
        if (accountSave === writing) {
          accountSave = undefined;
          if (!dirty()) showStatus(savedMessage);
        }
      }, error => showStatus(error.message));
    } else showStatus(savedMessage);
    if (openContainer){if(view==='Home' && !folder)openHomeFolder(updated.id);else navigate('Home',updated.id);}
    return true;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    persist();
  });
  function saveBeforeLeave() {
    if (dirty()) {
      if (!editableFile || !autosaveEnabled()) return;
      if (!name.validity.valid) return;
      if (!persist()) return Promise.reject();
    }
    if (accountSave) {
      // Leave only once the server acknowledges the last edit.
      form.inert = true;
      name.readOnly = true;
      return betaFlush().catch(error => {
        form.inert = false;
        name.readOnly = false;
        showStatus(error.message);
        throw error;
      });
    }
  }
  activeEditor = {type:file.type, trigger, form, readFile, scoutVersion:snapshot,
    updateTags(current,write){
      if(JSON.stringify(file)!==JSON.stringify(current))throw Error('The file changed. Reopen its latest version before editing tags.');
      file=write();
    },
    ...(content.scoutSelection ? {
      readScoutSelection:()=>({...content.scoutSelection(),version:snapshot()}),
      async applyScoutSelection(target,replacement){
        if(target.version!==snapshot() || !isNew && JSON.stringify(file)!==JSON.stringify(files.find(item=>item.id===file.id)))
          throw Error('The file changed. Select the content again and retry.');
        if(!name.reportValidity())throw Error('Give the open file a name before applying this edit.');
        content.applyScout(target,replacement);
        if(!persist())throw Error('The edit is in your open file. Save it from the editor.');
        if(accountSave)await accountSave;
      }
    } : {}),
    assistantBase(current) {
      if(isNew || JSON.stringify(file)!==JSON.stringify(current))throw Error('Reopen the latest version of this file before changing it.');
      if(dirty() && !autosaveEnabled())throw Error('Save your current edits before applying this action.');
      if(!name.validity.valid)throw Error('Give the file a name before applying this action.');
      return dirty()?readFile():current;
    },
    acceptAssistantFile(updated) {
      clearTimeout(autosaveTimer);file=updated;name.value=file.name;
      if(file.type==='Note')surface.querySelector('.note-writing-area').value=file.content || '';
      saved=snapshot();showStatus(savedMessage);
    },saveForInsertion:async()=>{if(!persist())throw Error('Could not save the current file.');return file;}, isNew:()=>isNew, dirty, scheduleSave, saveBeforeLeave,
    dispose() { clearTimeout(autosaveTimer);actions.remove();if(typeof stopLiveSession==='function')stopLiveSession(file.id);dispose?.(); }};
  showFileEditor(isNew ? name : form,file,options.spaceSidebar);
}
function showFileEditor(focusTarget,file,spaceSidebar) {
  activeEditor.spaceSidebar=spaceSidebar || spaceSidebarState();
  activeEditor.routeFile={id:file.id,type:file.type,sharedDocument:file.sharedDocument};
  workspaceNavigation.changed();
  $('editor').closest('main').classList.toggle('full-height-editor',Boolean($('editor-body').querySelector('.office-surface,.report-editor,.pdf-reader')));
  syncSidebarSelection();
  $('workspace-content').hidden = true;
  $('editor').hidden = false;
  startMountedSharedLive(file);
  if (narrowSidebar.matches) mobileSidebarCollapsed = true;
  if (narrowSidebar.matches || !activeEditor.spaceSidebar) setSidebarCollapsed(true);
  refreshAssistantContext();
  focusTarget.focus();
}

window.addEventListener('beforeunload', event => {
  if (activeEditor?.dirty()) event.preventDefault();
});


function analyze(sheet) {
  const sheets = workbookSheets(sheet.content);
  const [headers = [], ...rows] = sheet.officeExtension ? (sheet.officeSheetPreview || []) : evaluateSheet(sheets[0].rows,sheets,sheets[0].name);
  const shape = sheet.officeExtension ? 'First worksheet · comparing ' + rows.length + ' rows in the first three columns' : rows.length + ' data rows · ' + headers.length + ' columns';
  const changes = rows.flatMap(([label, before, after], index) => {
    if (!label?.trim() || !before?.trim() || !after?.trim()) return [];
    const change = Number(after) - Number(before);
    if (!Number.isFinite(change)) return [];
    return [label + ': ' + (change >= 0 ? '+' : '') + new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 6
    }).format(change) + ' (row ' + (index + 2) + ')'];
  });
  return { shape, body: changes.slice(0, 8).join('\n') || 'No comparable numeric values in columns 2 and 3.' };
}

function toggleMenu(open) {
  $('new-menu').hidden = !open;
  $('new').setAttribute('aria-expanded', String(open));
}
const quickCreate = ['Folder', 'Chat'];
function createOption(type) {
  const item = button('', () => {
    toggleMenu(false);
    openWorkspaceFile(create(type), true, { blank: true });
  });
  item.dataset.createType=type;
  item.append(icon(type), type === 'PDF' ? 'Import PDF' : type === 'Chat' ? 'New workspace chat' : 'New ' + type);
  warmOfficeOnIntent(item,{type});
  return item;
}
function chooseWorkspaceImport(directory=false) {
  const input=element('input');
  input.type='file';
  input.multiple=true;
  if(directory) input.setAttribute('webkitdirectory','');
  else input.accept=['.sync','.syncfile','.csv','.pdf','.md','.markdown','.txt',...Object.keys(officeExtensions).map(extension=>'.'+extension)].join(',');
  const destination=folder;
  input.onchange=()=>{
    const uploads=[...input.files];
    if(uploads.length && closeEditor(()=>importWorkspaceSelection(uploads,destination,directory))){
      void importWorkspaceSelection(uploads,destination,directory);
    }
  };
  input.click();
}
async function importWorkspaceSelection(uploads,destination,directory) {
  const folders=new Map();
  const problems=[];
  let imported;
  for(const upload of uploads){
    const extension=upload.name.split('.').at(-1).toLowerCase();
    const synchronous=extension==='sync' || extension==='syncfile';
    const officeType=Object.hasOwn(officeExtensions,extension) && officeExtensions[extension];
    try{
      if(!synchronous && !officeType && !['pdf','csv','md','markdown','txt'].includes(extension)) throw Error('Unsupported file type');
      if(officeType && !canRunOffice) throw Error('Office import requires the full editor');
      let parent=destination;
      const path=directory ? upload.webkitRelativePath.split('/').slice(0,-1) : [];
      let prefix='';
      for(const name of path){
        prefix+='/'+name;
        if(!folders.has(prefix)){
          const entry={...create('Folder',name),parent};
          if(!save([...files,entry])) throw Error('Could not save the folder');
          folders.set(prefix,entry.id);
        }
        parent=folders.get(prefix);
      }
      if(synchronous){
        imported=await openSynchronousFile(upload,{parent,open:false});
      } else {
        const name=upload.name.replace(/\.[^.]*$/,'') || 'Untitled';
        const text=['md','markdown','txt'].includes(extension);
        const file={...create(extension==='pdf'?'PDF':text?'Note':officeType || 'Sheet',name),parent};
        if(extension==='pdf') {
          if(!(await upload.slice(0,1024).text()).includes('%PDF-'))throw Error('The file does not contain a PDF header');
          imported=await commitOfficeBlob({...file,officeExtension:'pdf',content:{annotations:[]}},undefined,upload);
        } else if(officeType) imported=await commitOfficeBlob({...file,officeExtension:extension},undefined,upload);
        else {
          const value=await upload.text();
          file.content=text?value:parseCSV(value);
          if(!save([...files,file])) throw Error('Could not save the imported file');
          imported=file;
        }
      }
    }catch(error){problems.push(upload.name+' — '+error.message);}
  }
  if(problems.length) await workspaceAlert('Some files could not be imported. '+problems.slice(0,5).join(' · ')+(problems.length>5?' · '+(problems.length-5)+' more':''));
  if(!imported) return;
  if(!directory && uploads.length===1) openWorkspaceFile(imported);
  else if(directory) navigate('Home',folders.values().next().value || destination);
  else navigate(destination?'Home':'Recent',destination);
}
function importMenuOption(label,action){
  const item=button('',()=>{toggleMenu(false);action();});
  item.append(outlineIcon('import'),label);
  return item;
}
const newScoutChat=button('',()=>{toggleMenu(false);openScoutHome()});
newScoutChat.dataset.createType='Scout';
newScoutChat.append(outlineIcon('composeChat'),'New Scout chat');
$('new-menu').replaceChildren(
  importMenuOption('Import Files',()=>chooseWorkspaceImport()),
  importMenuOption('Import Folders',()=>chooseWorkspaceImport(true)),
  importMenuOption('Import folders and tasks',()=>importProjectsCsv()),
  element('hr', '', 'menu-divider'),
  newScoutChat,
  ...quickCreate.map(createOption),
  element('hr', '', 'menu-divider'),
  ...fileTypes.filter(type => !quickCreate.includes(type)).map(createOption)
);
$('brand').onclick = event => { event.preventDefault(); navigate('Home'); };
$('new').textContent = '';
$('new').append(outlineIcon('plus'), element('span', 'New', 'nav-label'));
$('new').setAttribute('aria-label', 'New');
$('new').title = 'New';
$('sidebar-toggle').append(outlineIcon('sidebar'));
const narrowSidebar = window.matchMedia('(max-width: 760px)');
let mobileSidebarCollapsed = true;

function setSidebarCollapsed(collapsed, animate = true) {
  document.body.classList.toggle('sidebar-motion', animate && document.body.classList.contains('sidebar-initialized'));
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  $('sidebar-toggle').setAttribute('aria-expanded', String(!collapsed));
  $('sidebar-toggle').setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
  $('sidebar-toggle').title = $('sidebar-toggle').getAttribute('aria-label');
}

function dismissMobileSidebar() {
  if (!narrowSidebar.matches || document.body.classList.contains('sidebar-collapsed')) return false;
  mobileSidebarCollapsed = true;
  setSidebarCollapsed(true);
  return true;
}

function restoreSidebar(animate = true) {
  setSidebarCollapsed(narrowSidebar.matches ? mobileSidebarCollapsed :
    workspaceStorage.getItem('synchronous.sidebarCollapsed') === 'true', animate);
}

restoreSidebar(false);
document.body.classList.add('sidebar-initialized');
narrowSidebar.addEventListener('change', () => {
  // Crossing the initial-layout breakpoint should preserve the user's open panes.
  mobileSidebarCollapsed = document.body.classList.contains('sidebar-collapsed');
});
$('sidebar-toggle').onclick = () => {
  const collapsed = !document.body.classList.contains('sidebar-collapsed');
  setSidebarCollapsed(collapsed);
  if (narrowSidebar.matches) {
    mobileSidebarCollapsed = collapsed;
  } else {
    try { workspaceStorage.setItem('synchronous.sidebarCollapsed', String(collapsed)); } catch {}
  }
};
$('new').onclick = () => toggleMenu($('new-menu').hidden);
document.addEventListener('click', event => {
  if (!$('new-menu').hidden && !event.target.closest('.new-wrap')) toggleMenu(false);
});
document.addEventListener('keydown', event => {
  if (activeEditor && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    activeEditor.form.requestSubmit();
    return;
  }
  if (event.key === 'Escape' && !event.defaultPrevented) {
    if (!$('new-menu').hidden) {
      toggleMenu(false);
      $('new').focus();
      return;
    }
    if (!document.querySelector('dialog[open],:popover-open') && dismissMobileSidebar()) {
      $('sidebar-toggle').focus({preventScroll:true});
      return;
    }
    toggleMenu(false);
  }
});
$('sort').onclick = () => {
  library.sort = library.sort === 'newest' ? 'oldest' : 'newest';
  render();
  $('sort').focus();
};
const workspaceSearch = initializeWorkspaceSearch();
$('workspace-notifications').addEventListener('beforetoggle',event=>{
  if(event.newState!=='open')return;
  event.currentTarget.querySelector('p').textContent=homeNotificationText() || 'No notifications yet.';
  briqPreferences.renderAlerts();
  const rail=event.source?.closest('.preview-rail [data-group]');
  const bounds=rail?.getBoundingClientRect();
  const panel=event.currentTarget;
  panel.style.top=bounds?Math.max(8,Math.min(bounds.top,innerHeight-Math.min(480,innerHeight*.7)-8))+'px':'auto';
  panel.style.bottom=bounds?'auto':'max(8px,env(safe-area-inset-bottom))';
});
$('file-menu').addEventListener('toggle', event => {
  if (event.newState === 'closed' && !$('file-menu').matches(':popover-open')) closeFileMenu();
});
window.addEventListener('resize', closeFileMenu);
document.addEventListener('scroll', event => {
  if (!$('file-menu').contains(event.target)) closeFileMenu();
}, true);
initializeWorkspaceSettings();
$('office-autosave').checked = workspaceStorage.getItem(autosaveKey) !== 'false';
$('office-autosave').onchange = () => setAutosave(autosaveEnabled());
$('csv').onchange = async () => {
  const upload = $('csv').files[0];
  $('csv').value = '';
  if (!upload) return;
  try {
    if (canRunOffice) return openWorkspaceFile(create('Sheet', upload.name.replace(/\.csv$/i, '')), true, { csv: upload });
    if (upload.size > 1024 * 1024) throw new Error('Choose a CSV up to 1 MB.');
    const rows = parseCSV(await upload.text());
    if (rows.length > 500 || rows.some(row => row.length > 50)) {
      throw new Error('Use up to 500 rows and 50 columns.');
    }
    openWorkspaceFile(create('Sheet', upload.name.replace(/\.csv$/i, ''), rows), true);
  } catch (error) {
    workspaceAlert('Could not import CSV. ' + error.message);
  }
};
window.addEventListener('storage',event => {
  if (event.key === autosaveKey) return applyAutosave(event.newValue !== 'false');
  // A tab can save an edit and its parent can save Scout's receipt before
  // the first storage event arrives. Never roll either frame back to that older value.
  const previousFiles=files;
  if (event.key === 'synchronous.files' && event.newValue) files = folderRecords(JSON.parse(workspaceStorage.getItem(event.key) || event.newValue));
  else if (event.key === recordsKey && event.newValue) workspaceRecords = JSON.parse(workspaceStorage.getItem(event.key) || event.newValue);
  else return;
  if(window.scoutPaneStorage?.(event.key,previousFiles))return;
  // Saving the parent Scout transcript is not a Mail navigation. Keep the
  // current thread, filters and unsent inline editor mounted across chat saves.
  if(window.frameElement?.hasAttribute('data-scout-mail') && ['Email','Drafts'].includes(view))return;
  render();
});
const linkedLibraries=new Map(['Docs','Sheets','Slides','Drawings','Messages','Meetings'].map(name=>['#'+name.toLowerCase(),name]));
function startWorkspace(){
  if(workspaceStorage.filesReady)loadWorkspaceFiles();
  initializeRecovery();
  initializeAssistant();
  const connectedKey = /^#account-(drive|onedrive|gmail|outlook)$/.exec(location.hash)?.[1];
  if (connectedKey) {
    let previous;
    try {previous=JSON.parse(sessionStorage.getItem('synchronous.cloudReturn'));} catch {}
    sessionStorage.removeItem('synchronous.cloudReturn');
    const views = ['Folders','Docs','Sheets','Slides','Drawings'];
    view = driveService(connectedKey) ? (views.includes(previous?.view) ? previous.view : 'Folders') : 'Email';
    if (!driveService(connectedKey)) activeMailbox=connectedKey;
    history.replaceState(null,'',location.pathname + location.search);
  }
  if (['#calendar-connected','#calendar-auth-cancelled','#notes-account'].includes(location.hash)) {
    view = location.hash === '#notes-account' ? 'Notes' : 'Calendar';
    history.replaceState(null,'',location.pathname + location.search);
  }
  placePageSearch($('plugin-catalog').querySelector('.catalog-toolbar')).id = 'plugin-search-toggle';
  if (restoreCalendarLink()) view = 'Calendar';
  if(linkedLibraries.has(location.hash))view=linkedLibraries.get(location.hash);
  buildWorkspaceNav();
  workspaceNavigation.initialize();
  openFinancialPlanLink();
  window.addEventListener('hashchange',openFinancialPlanLink);
  if(['#settings-connections','#settings-billing','#settings-storage'].includes(location.hash)){
    const section=location.hash.slice('#settings-'.length);
    history.replaceState(null,'',location.pathname+location.search);
    openWorkspaceSettings(section);
  }
  if (connectedKey && driveService(connectedKey)) browseCloudFiles(connectedKey);
  if (location.protocol !== 'file:') {
    openTransferredOfficeFile();
  }
}
// The engine uses public resources only. Overlap startup with the account
// manifest, while keeping file selection and permission checks behind it.
if(canRunOffice)prepareOfficeEngine();
// Resolve the file manifest before restoring routes to a chat or editor.
const workspaceReady=workspaceStorage.filesReady?.then(startWorkspace);
if(!workspaceReady)startWorkspace();
window.addEventListener('pageshow',scheduleWorkspacePreload);
document.addEventListener('visibilitychange',scheduleWorkspacePreload);

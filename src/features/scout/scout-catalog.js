// Public capabilities only. A directory entry never authorizes an account read.
// Keep provider names in sync with appCatalog(), pluginAccountKeys and fileConnectors.
const scoutCatalog=(()=>{
  const services=new Map();
  function service(kind,provider,...names){
    for(const name of names)services.set(name.toLowerCase(),{name,kind,provider});
  }
  service('files','drive','Google Drive','Google Docs','Google Sheets','Google Slides','Google Drawings');
  service('files','onedrive','Microsoft OneDrive','Microsoft Word','Microsoft Excel','Microsoft PowerPoint','Microsoft Visio');
  service('mail','gmail','Gmail');
  service('mail','outlook','Microsoft Outlook');
  service('calendar','google','Google Calendar');
  service('calendar','microsoft','Microsoft Calendar');
  service('notes','notion','Notion');
  service('notes','onenote','Microsoft OneNote');
  for(const [id,name] of Object.entries({
    github:'GitHub',stripe:'Stripe',shopify:'Shopify',airtable:'Airtable',hubspot:'HubSpot',
    instagram:'Instagram',facebook:'Facebook Pages',alphavantage:'Alpha Vantage',api:'Custom API'
  }))service('data',id,name);
  for(const [id,name] of Object.entries({
    slack:'Slack',discord:'Discord',teams:'Microsoft Teams',sms:'Text message',telegram:'Telegram',webhook:'Webhook'
  }))service('destination',id,name);
  const capabilities={
    files:'File search and reviewed reads or imports',
    calendar:'Calendar events and availability with permission',
    mail:'Mailbox search and reviewed email actions',
    notes:'Page search and reviewed reads or imports',
    data:'Read-only agent data source',
    destination:'Agent delivery destination only. No message history access',
    shortcut:'Directory shortcut only. No private account access'
  };
  const lookup=name=>services.get(String(name).toLowerCase());
  // Inject only the public directory descriptors. The meeting service uses
  // the same intent parser without loading browser accounts or saved URLs.
  let describe=()=>null;
  function registerDirectory({readers,files,selfHosted,transfer}){
    describe=app=>{
      const reader=readers.get(app.name),file=files.get(app.name);
      if(reader)return {kind:'reader',connector:reader[0],capability:'View '+reader[1]+' with a connected account'};
      if(file?.browseOnly)return {kind:'browse',connector:file.account,capability:'Browse, search and open originals through '+file.account};
      if(selfHosted(app))return {kind:'server',connector:'self-hosted server in Briq',capability:'Preview a user-configured read-only JSON endpoint in Plugins'};
      const label=transfer(app);
      if(label)return {kind:'transfer',connector:label,capability:label+' using a supplied file or link'};
    };
  }
  function entry(app){
    const service=lookup(app.name);
    const extra=describe(app);
    const kind=extra?.kind||service?.kind||'shortcut';
    const capability=[extra?.capability,(!extra||extra.kind==='reader')&&capabilities[service?.kind||kind]].filter(Boolean).join('. ');
    return {name:app.name,group:app.group,description:app.description,
      connector:extra?.connector||service?.provider||'shortcut only',kind,capability};
  }
  function search(apps,query,page=1){
    if(!Number.isSafeInteger(page)||page<1||page>10000)throw Error('Choose a valid plugin page.');
    const term=query.toLowerCase().trim();
    const exact=apps.filter(a=>a.name.toLowerCase()===term);
    const matches=exact.length?exact:apps.filter(app=>!term||
      [app.name,app.group,app.description].some(s=>s?.toLowerCase().includes(term)));
    const index=(page-1)*20;
    return {total:matches.length,page,pages:Math.ceil(matches.length/20),
      items:matches.slice(index,index+20).map(entry)};
  }
  function command(prompt){
    if(typeof prompt!=='string'||prompt.length>240||/[\r\n]/.test(prompt))return;
    const q=prompt.trim().replace(/^(?:(?:please|can you|could you|hey scout)[, ]+)+/i,'').replace(/[.?!]$/,'');
    const list=q.match(/^(?:(?:list|show|browse|search|find)(?: me)?(?: all)?(?: available)?(?: briq)? plugins?(?:(?: for| matching| named| called| in)? (.+?))?|(?:what|which) plugins are available)(?:,? page (\d{1,4}))?$/i);
    const named=q.match(/^(?:find|show|describe|check|look up|tell me about) (?:the )?(.+?) plug-?in$/i);
    const available=q.match(/^is (.+?) (?:a(?:n available)? (?:briq )?plug-?in|available as a plug-?in)$/i);
    if(!list&&!named&&!available)return;
    let term=(list?.[1]??named?.[1]??available?.[1]??'').replace(/^[“"]|[”"]$/g,'').trim();
    let page=Number(list?.[2]||1);
    if(/^page \d{1,4}$/i.test(term)){page=Number(term.split(' ')[1]);term='';}
    if(!page||term.length>180||/[<>\x60\\[\]]/.test(term)||/\b(?:connected|added|installed|enabled|then|don['’]t|without|except|excluding)\b/i.test(term))return;
    return {term,page};
  }
  function answer(prompt,apps){
    const parsed=command(prompt);
    if(!parsed)return;
    const {term,page}=parsed;
    const result=search(apps,term,page);
    if(!result.total){
      const extra=lookup(term);
      if(extra)return extra.name+' · '+capabilities[extra.kind]+'. Check connections in Briq.';
      return 'No matches in the Briq plugin directory. Try a different name or category.';
    }
    if(page>result.pages)return 'That search has '+result.pages+' pages. Choose an earlier page.';
    const summary=result.total+' plugin'+(result.total===1?'':'s')+' · Page '+page+' of '+result.pages;
    return [summary,...result.items.map(r=>'• '+r.name+' — '+r.capability),
      ...(page<result.pages?['Next page · “List plugins'+(term?' for '+term:'')+' page '+(page+1)+'”']:[]),
      ...(result.items.some(r=>r.kind!=='shortcut')?['Account access depends on your connections and reading permissions.']:[])
    ].join('\n');
  }

  // Meeting controls and public answers share no private credentials. Match
  // requests for private work before considering participant names or stage commands.
  const names=[...services.keys(),'onedrive','outlook','onenote','facebook','google workspace','connected api'];
  const namedService=new RegExp('\\b(?:'+names.join('|')+')\\b','i');
  function privateRequest(text){
    if(/^show (?:my |the )?plugins[.!?]?$/i.test(text))return false;
    if(command(text))return true;
    const q=text.replace(/[.!?]+$/,'');
    if(/^(?:open|show|launch) (?:my |a )?(?:private )?(?:scout|workspace) chat$/i.test(q))return false;
    if(/^(?:show|open|display|pull up) (?:my |our |the )?(?:crm|home|calendar|files|documents|notes|messages|contacts|folders|workspace|plugins|spreadsheets|(?:workspace )?dashboard)$/i.test(q))return false;
    if(/^(?:do not|don['’]t|never|avoid|stop|cancel)\b/i.test(q))return false;
    if(/^(?:show everyone|show the room|present) (?:my |the )?workspace dashboard$/i.test(q))return false;
    if(!/^(?:what|which|where|how many|how much|who|when|is|are|list|search|filter|open|show|pull up|find|check|get|fetch|read|review|use|summari[sz]e|analy[sz]e|compare|share|send|post|draft|reply|email|edit|update|create|import|export|remove|add|look up|display|present|build|make)\b/i.test(q))return false;
    if(/\b(?:plugins?|added (?:shortcuts|apps)|(?:apps|integrations|accounts|services) (?:are|do i have) connected|connected (?:accounts|apps|services|tools|integrations)|(?:my|our) (?:crm|workspace|pdfs|chats|charts|sheets|forms|snippets|drawings|databases|files|documents|notes|messages|mailbox|folders|contacts|spreadsheets|deals|leads)|(?:the |this )?workspace (?:files|content|documents|data))\b/i.test(q)){
      return true;
    }
    if(/^(?:search|find|review|read|summari[sz]e|analy[sz]e|compare|check)\b/i.test(q)&&
       /\b(?:workspace|crm|inbox|emails?|customer records|calendar events|tasks|documents|spreadsheets|pdfs|chats|forms|snippets|drawings|databases|project files)\b/i.test(q)&&
       !/^search (?:in )?(?:crm|tasks|calendar|docs|sheets|files|messages|notes)\b/i.test(q))return true;
    return namedService.test(q)&&!/\b(?:did (?:we|they)|was said|in (?:the |this )?(?:transcript|meeting|discussion)|mean by|talk about|did .+ say)\b/i.test(q);
  }
  return {registerDirectory,lookup,entry,search,command,answer,privateRequest};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=scoutCatalog;

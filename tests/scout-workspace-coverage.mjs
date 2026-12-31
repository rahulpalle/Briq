import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import catalog from '../src/features/scout/scout-catalog.js';
import knowledge from '../src/features/scout/scout-knowledge.js';
import {appCatalog} from '../server/agents/agent-apps.mjs';

const src=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const registry=src('src/features/plugins/plugins.js').split('function readEvernoteExport')[0];
const {pluginApps,pluginAccountKeys,fileConnectors,pluginServers,pluginTransferLabel}=vm.runInNewContext(
  src('vendor/plugin-directory.js')+'\n'+registry+'\n;({pluginApps,pluginAccountKeys,fileConnectors,pluginServers,pluginTransferLabel})',
  {window:{addEventListener(){}},scoutCatalog:catalog,workspaceStorage:{getItem:()=>null}});
const connectors=src('src/features/scout/scout-connectors.js');
test('every directory entry is discoverable by name and pagination, with no inferred account access',()=>{
  const names=new Set(pluginApps.map(app=>app.name));
  assert.equal(names.size,pluginApps.length);
  assert.ok(pluginApps.every(app=>catalog.entry(app).kind!=='shortcut'));
  const found=new Set();
  for(let page=1;page<=Math.ceil(names.size/20);page++){
    const prompt='List plugins page '+page;
    assert.deepEqual(catalog.command(prompt),{term:'',page});
    const reply=catalog.answer(prompt,pluginApps);
    for(const app of catalog.search(pluginApps,'',page).items){
      assert.ok(reply.includes(app.name));
      found.add(app.name);
    }
  }
  assert.deepEqual(found,names);
  const live=appCatalog();
  for(const app of live){
    const service=catalog.lookup(app.name);
    assert.deepEqual([service?.kind,service?.provider],[app.kind,app.type],app.name);
  }
  for(const app of pluginApps){
    const expected=pluginAccountKeys.get(app.name)||fileConnectors.get(app.name)?.account||
      (pluginServers.isServer(app)?'self-hosted server in Briq':pluginTransferLabel(app))||live.find(c=>c.name===app.name)?.type||'shortcut only';
    const entry=catalog.entry(app);
    assert.equal(entry.connector,expected,app.name);
    const reply=catalog.answer('Find plugin '+app.name,pluginApps);
    assert.ok(reply?.includes('1 plugin ·')&&reply.includes(app.name+' — '+entry.capability),app.name);
  }
  assert.match(catalog.answer('Is Slack available as a plugin?',pluginApps),/delivery destination only/i);
  assert.match(catalog.answer('What plugins are available?',pluginApps),/Page 1 of/);
  for(const q of ['Which plugins are connected?','List my connected plugins','Check Gmail','Add Stripe','Do not list plugins'])
    assert.equal(catalog.answer(q,pluginApps),undefined,q);
});

test('all workspace file types are searchable within their readable fields',()=>{
  const samples={
    Space:{tasks:[{title:'SpaceWork'}]},
    Folder:{tasks:[{title:'FolderWork'},{title:'Forbidden',trash:true}]},
    Doc:{content:{html:'<p data-secret="Forbidden">DocWork</p><script>Forbidden</script>'}},
    Sheet:{content:{worksheets:[{name:'Vault',hidden:true,rows:[['Forbidden']]},
      ...Array.from({length:25},()=>({name:'Early',rows:[]})),
      {name:'Late',rows:[...Array.from({length:1150},()=>['z'.repeat(105)]),['SheetWork']]}]}},
    Chat:{content:[{text:'ChatWork',links:[{name:'Qwertylink',token:'Forbidden'}]}]},
    Slide:{content:[['Roadmap','Summary',null,'Timeline',{speakerNotes:'SlideWork'}]]},
    Chart:{content:{pages:[{name:'Graph',visuals:[{title:'ChartWork'}]}],rows:[['City',42]]}},
    Form:{content:{fields:[{label:'Choice',options:['FormWork']}],responses:[{text:'Forbidden'}]}},
    Note:{note:{items:[{text:'NoteWork'}]}},Snippet:{content:'SnippetWork'},
    Database:{content:{fields:[{id:'key',name:'Field'},{id:'ref',type:'relation'}],
      records:[{values:{key:['DatabaseWork'],ref:'Forbidden',unknown:'Forbidden'}},{trash:true,values:{key:'Forbidden'}}]}},
    Drawing:{content:[{path:'Forbidden'}]},PDF:{officeBlob:'Forbidden',officeExcerpt:'PDFWork'}
  };
  const types=vm.runInNewContext(src('src/core/app.js').split('const connectors =')[0]+'\n;types');
  assert.deepEqual(Object.keys(samples).sort(),Object.keys(types).sort());
  const files=Object.entries(samples).map(([type,row],id)=>({...row,type,name:'Item '+id,id:String(id)}));
  files.push({type:'Note',name:'Forbidden',trash:true},{type:'Chat',assistantChat:true,name:'Other',content:['Forbidden']});
  for(const file of files.slice(0,-2)){
    const query=file.type==='Drawing'?'strokes':file.type+'Work';
    const {items,total}=knowledge.search(files,query);
    assert.equal(total,1,query);
    assert.equal(items[0].id,file.id);
    assert.ok(knowledge.excerpt(items[0].excerpt,query,200).includes(query),query);
  }
  assert.equal(knowledge.search(files,'Qwertylink').total,1);
  assert.equal(knowledge.search(files,'Forbidden').total,0);
  assert.doesNotMatch(JSON.stringify(knowledge.search(files,'Work')),/Forbidden/);
});

test('explicit data attachments narrow the named tools and calendars stay separate from storage',async()=>{
  const {named,discover}=vm.runInNewContext(connectors+'\n;({named:scoutRequestedData,discover:scoutDiscoverApps})',{
    scoutCatalog:catalog,pluginAccountKeys,fileConnectors,cloudApps:{drive:'Google Drive'},mailProviders:['gmail','outlook'],
    refreshPluginAccounts:async()=>({google:{connected:true},microsoft:{connected:true},drive:{connected:true}})
  });
  const plugin=name=>({plugin:true,name});
  const stripe=plugin('Stripe');
  assert.deepEqual([...named('Check Stripe revenue',[stripe])],['stripe']);
  for(const [text,items] of [['Compare Stripe and Shopify',[stripe]],['Read Stripe',[plugin('Slack')]],
    ['List all connected apps',[stripe]],['Read Stripe',[stripe,{file:{}}]],['Do not use Stripe',[stripe]],
    ['Show GitHub issues',[stripe]],['Show "Stripe" totals',[stripe]],['Read Stripe',[{...stripe,file:{}}]]])
    assert.equal(named(text,items).length,0,text);
  const request={signal:new AbortController().signal};
  const apps=await discover([plugin('Google Calendar')],request,false);
  assert.deepEqual([...request.calendars],['google']);
  assert.equal(apps.size+request.fileProviders.size+request.mailProviders.size,0);
});

test('switching workspaces during discovery discards old grants and in-flight results',async()=>{
  let workspace='first';
  const host={},pending=new Map();
  const provider=vm.runInNewContext(src('src/features/agents/agent-connect.js')+'\n;agentConnect',{
    scoutHost:()=>host,currentMessagesWorkspace:()=>workspace,workspaceHasServer:true,agentTools:{runsChanged(){}},
    agentAutomation:{request:(op,args,id)=>new Promise(resolve=>pending.set(id,resolve))}
  });
  const first=provider.load();
  workspace='second';
  const second=provider.load();
  pending.get('second')({apps:[{id:'current'}],grants:[]});
  await second;
  pending.get('first')({apps:[{id:'old'}],grants:[{id:'old'}]});
  await assert.rejects(first,/Workspace changed/);
  assert.equal((await provider.load()).apps[0].id,'current');
  assert.equal(host.agentConnectState.grants.old,undefined);
});

test('a connected file must still belong to the same account after review and download',async()=>{
  for(const stage of ['approve','download']){
    const account={email:'one@example.test',connected:true};
    const change=()=>{account.email='other@example.test';};
    let reads=0;
    const read=vm.runInNewContext(connectors+'\n;scoutFileConnector',{
      pluginAccounts:{notion:account},scoutCheckReading(){},
      scoutApprove:async()=>{if(stage==='approve')change();},
      notionRequest:async()=>{reads++;change();return {content:'private'};}
    });
    await assert.rejects(read({provider:'notion',id:'entry',operation:'read_connected_file'},{
      fileProviders:new Set(['notion']),cloudFiles:new Map([['entry',{app:'notion',account:account.email,item:{name:'Page'}}]])
    }),/account changed/);
    assert.equal(reads,stage==='approve'?0:1);
  }
});

test('every registered shortcut supports exact tool lookup, review, details, add and remove in isolated storage',async()=>{
  const directory=src('src/features/plugins/plugins.js');
  const save=directory.slice(directory.indexOf('function setPluginAdded('),directory.indexOf('const pluginScoutExamples'));
  const storage=new Map(),opened=[];
  let reviews=0;
  const tool=vm.runInNewContext([src('vendor/plugin-directory.js'),registry,save,connectors,';scoutPluginDirectory'].join('\n'),{
    window:{addEventListener(){}},workspaceStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
    scoutCatalog:catalog,scoutCheckRequest(request){if(request.revoked)throw Error('revoked');},
    scoutApprove:async request=>{reviews++;if(request.cancel)throw Error('cancelled');if(request.revoke)request.revoked=true;},
    scoutHost:()=>({openPluginDetail:app=>opened.push(app.name)}),renderPluginCatalog(){}
  });
  for(const {name:query} of pluginApps){
    const run=(operation,request={})=>tool({operation,query},request);
    const lookup=await run('search');
    assert.equal(lookup.length,1,query);
    assert.equal(lookup[0].name,query);
    assert.equal((await run('details')).opened,query);
    assert.equal(opened.at(-1),query);
    assert.equal((await run('add_shortcut')).shortcut,true);
    assert.deepEqual(JSON.parse(storage.get('synchronous.addedApps')),[query]);
    assert.equal((await run('remove_shortcut')).shortcut,false);
    assert.deepEqual(JSON.parse(storage.get('synchronous.addedApps')),[]);
  }
  assert.equal(reviews,pluginApps.length*3);
  const action={operation:'add_shortcut',query:'Canva'};
  await assert.rejects(tool(action,{cancel:true}),/cancelled/);
  await assert.rejects(tool(action,{revoke:true}),/revoked/);
  assert.deepEqual([...storage],[['synchronous.addedApps','[]']]);
});

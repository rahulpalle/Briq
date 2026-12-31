import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {appCatalog,appTopics} from '../server/agents/agent-apps.mjs';
import {presentationIntent} from '../server/meetings/scout-room.mjs';
import {researchRequest} from '../server/meetings/web-research.mjs';
import {changeStage,describeStage} from '../server/meetings/scout-stage.mjs';

const source=readFileSync(new URL('../src/features/meetings/meeting-sources.js',import.meta.url),'utf8');
const signal=new AbortController().signal;
function fixture(extra={}){
  const calls=[],catalog=appCatalog(),apps=catalog.map(({kind,type,name})=>({kind,type,name,service:name,id:crypto.randomUUID(),at:1234}));
  const ctx={crypto,cloudApps:{},calendarNames:{},files:[],window:{},addedPlugins:[],assistantReadingMode:()=>'workspace',
    currentMessagesWorkspace:()=> 'one',agentConnect:{supported:()=>true},refreshPluginAccounts:async()=>({}),
    cloudCalendarRequest:async()=>({}),agentAutomation:{request:async op=>{assert.equal(op,'connections');return {apps};}},
    scoutDataRead:async(request,data)=>{calls.push(data);if(data.topic==='data')return {data:[{label:'A',value:3}]};return {current:{orders:6},previousPeriod:{orders:3}};},...extra};
  return {ctx,calls,apps,meeting:runInNewContext(source+'\nmeetingSources;',ctx)};
}
test('every readable catalog connector and topic is selectable, with no delivery route',async()=>{
  const {meeting,apps,calls}=fixture(),src=meeting.session();
  const {entries,unreadable}=await src.discover(signal);
  assert.deepEqual([...entries.map(e=>e.tag)].sort(),apps.filter(a=>a.kind==='data').map(a=>a.type).sort());
  assert.deepEqual([...unreadable].sort(),apps.filter(a=>a.kind==='destination').map(a=>a.name).sort());
  assert.equal(calls.length,0);
  for(const e of entries){
    const app=apps.find(a=>a.type===e.tag);
    assert.deepEqual([...e.topics].sort(),Object.keys(appTopics(e.tag)).sort());
    assert.ok(!JSON.stringify(e).includes(app.id));
    for(const topic of e.topics){
      const result=await src.read(e.key,{topic,term:'',period:'last_7_days'},signal);
      assert.equal(calls.at(-1).id,app.id);assert.equal(calls.at(-1).kind,'data');
      assert.equal(calls.at(-1).topic,topic);
      await result.verify(signal);
    }
    await assert.rejects(src.read(e.key,{topic:'send'},signal),/available report/);
  }
  await assert.rejects(src.read(apps.find(a=>a.kind==='destination').id,{},signal),/Reopen/);
});
test('report extraction preserves currencies, blanks and warnings, dropping private fields',()=>{
  const {meeting}=fixture();
  const data={current:{net:{USD:1284,EUR:98},secret:'bad',nested:{apiKey:'bad'}},previousPeriod:{net:{EUR:120}},testMode:true,partial:true};
  const result=meeting.reportTables({type:'stripe'},'revenue',data);
  assert.deepEqual(JSON.parse(JSON.stringify(result.tables[0].cells)),[['Period','Net · USD','Net · EUR'],['Previous','','120'],['Current','1284','98']]);
  assert.doesNotMatch(JSON.stringify(result),/bad/);assert.match(result.warning,/Partial results/);
  const api=meeting.reportTables({type:'api'},'data',{data:[{title:'Q4',cost:125},{cost:0,token:'hidden'}]});
  assert.deepEqual(JSON.parse(JSON.stringify(api.tables[0].cells)),[['Title','Cost'],['Q4','125'],['','0']]);
});
test('stored handles cannot cross an account, reading mode or workspace boundary',async()=>{
  const {meeting,ctx,apps}=fixture(),src=meeting.session(),{entries}=await src.discover(signal);
  const item=entries.find(e=>e.tag==='stripe'),read=()=>src.read(item.key,{topic:'revenue',period:'last_7_days',term:''},signal);
  const preview=await read();
  apps.find(a=>a.type==='stripe').at++;
  await assert.rejects(preview.verify(signal),/connection changed/);
  await assert.rejects(meeting.session().read(item.key,{},signal),/Reopen/);
  ctx.currentMessagesWorkspace=()=>'two';await assert.rejects(read(),/access changed/);
  ctx.currentMessagesWorkspace=()=>'one';ctx.window.betaAccount={};await assert.rejects(read(),/access changed/);
  ctx.assistantReadingMode=()=>'off';
  const limited=meeting.session();
  assert.equal(limited.list('sheet').length,0);
  await assert.rejects(limited.discover(signal),/Entire workspace/);
});
test('a stale provider response never fills the active selection',async()=>{
  const control=new AbortController();
  const {meeting}=fixture({scoutDataRead:async()=>{control.abort();return {orders:42};}});
  const src=meeting.session(),item=(await src.discover(signal)).entries.find(e=>e.tag==='stripe');
  await assert.rejects(src.read(item.key,{topic:'revenue'},control.signal),/abort/i);
});
test('private requests go to the host and retain the requested format',()=>{
  for(const [q,key,format] of [
    ['Compare our Stripe revenue this month','stripe','dashboard'],['Chart our tasks by status','tasks','dashboard'],
    ['Please present our Google Slides','drive','slides'],['Show our Microsoft Excel table','onedrive','sheet'],
    ['Present my Gmail email','gmail','document'],['Present our Outlook calendar','microsoft','document'],
    ['Show the onboarding drawing','file','document'],['Show a chart from our CRM pipeline','deals','dashboard'],
    ['Present last meeting materials','meetings','document'],['Show the HubSpot dashboard','hubspot','dashboard'],
    ['Present our whiteboards','boards','sheet'],['Show a table from our GitHub issues','github','sheet'],
    ['Walk us through the Notion page','notion','document'],['Present our Google calendar','google','document']
  ]){
    const plan=presentationIntent(q);
    assert.equal(plan?.sourceTag,key,q);assert.equal(plan.host,true);assert.equal(plan.format,format,q);
  }
  for(const q of ['send my gmail email','show me my Stripe report privately','do not display the database',
    'show a chart of public data from Stripe online','create a new task in our CRM'])
    assert.ok(!presentationIntent(q)?.sourceTag,q);
  for(const q of ['Search the web for our CRM sales','Compare my Google Drive budget online','find a spreadsheet on the web'])
    assert.equal(researchRequest(q,null,{connected:true,addressed:true}),undefined);
});
test('reviewed drawing geometry and comparisons have no arbitrary metadata or misleading total',()=>{
  const drawing=[{points:[[8,1],[45,55]],color:'#04cabc',privateId:'bad'}];
  const content={kind:'document',title:'Plan',drawing,rows:[['Sketch','Plan']]};
  const start=content=>changeStage(null,{action:'start',content});
  assert.ok(!Object.hasOwn(start(content).drawing[0],'privateId'));
  for(const bad of [{color:'url(https://example.test)'},{width:-1},{points:[[1,NaN]]},{points:Array(5001).fill([0,0])}])
    assert.throws(()=>start({...content,drawing:[{...drawing[0],...bad}]}),/valid drawing/);
  const stage=start({kind:'dashboard',style:'bar',metric:'Revenue',title:'Comparison',rows:[['Previous',200],['Current',140]]});
  assert.match(describeStage(stage),/Change -60/);assert.doesNotMatch(describeStage(stage),/340/);
});


test('workspace tables, files, summaries and text readers respect local visibility',async()=>{
  const files=[
    {id:'1',type:'Folder',name:'Release',tasks:[{id:'a',title:'Ship'},{id:'b',title:'Old',archived:true}]},
    {id:'2',type:'Note',content:'Ready',name:'Notes',meetingId:'session',updated:1},
    {type:'Note',name:'Removed',trash:true},{type:'Chat',name:'Private chat',assistantChat:true},
    {type:'Note',name:'Archived',note:{archived:true}},
    {id:'form',name:'Poll',type:'Form',content:{fields:[{label:'Preference'}],responses:[{}]}},
    {id:'db',name:'Table',type:'Database',content:{fields:[{name:'Value',id:'cost'}],records:[{values:{cost:0}}]}}
  ];
  const workspaceRecords=[{id:'event',type:'event',title:'Private meeting',private:true},
    {id:'session',type:'meeting',title:'Q4',when:'2026-01-19'},
    {id:'draft',type:'draft',title:'Summary',body:'Prepared',recipient:'private@example.test'}];
  const {meeting}=fixture({files,workspaceRecords,isContainer:f=>f.type==='Folder',noteText:f=>f.content,assistantFileText:f=>f.content,
    calendarOccurrences:item=>[{item}],visibleCalendarRecord:()=>true,meetingRoomId:()=>null,formResponseRows:()=>[['Reply'],['Yes']],
    collabRequest:async(op,{room})=>op==='inbox'?{rooms:[{kind:'board',name:'Board',id:'b'},{kind:'message',name:'Channel',id:'c'}]}:
      {items:room==='c'?[{author:'Maya',message:'Hello'}]:[{sent:1,shape:{type:'note',text:'Removed',id:'a'}},{sent:2,shape:{type:'erase',id:'a'}},{sent:3,shape:{type:'note',id:'b',text:'Active'}}]},
    scoutBusinessRecords:({source})=>({next:null,byStage:[],items:source==='tasks'?[{projectId:'1',id:'a',name:'Ship'},{projectId:'1',id:'b',name:'Old'}]:[{name:source}]})});
  const s=meeting.session(),list=s.list('document');
  assert.doesNotMatch(JSON.stringify(list),/Archived|Removed|Private chat/);
  const params={term:'',start:'2026-01-15',end:'2026-01-20'};
  const results={};
  for(const item of list){
    let page=await s.read(item.key,params,signal);
    if(page.choose)page=await s.read(page.items[0].key,params,signal);
    results[item.name]=page;
  }
  assert.doesNotMatch(JSON.stringify(results),/Removed|Private meeting|private@example|Old/);
  assert.equal(results['Meeting materials'].text,'Ready');assert.equal(results['Saved drafts'].text,'Prepared');
  assert.equal(results.Table.tables[0].cells[1][0],0);
  assert.match(JSON.stringify(results.Poll),/Yes/);assert.match(JSON.stringify(results.Whiteboards),/Active/);
  assert.match(JSON.stringify(results.Messages),/Hello/);
  assert.ok(Object.keys(results).length>=17);
  files[1].updated++;assert.throws(results.Notes.verify,/file changed/);
});
test('read-only plugin lists and server labels stay private until selected and rechecked',async()=>{
  const reads=[],account={connected:true,email:'owner@example.test'};
  let connected=true;
  const {meeting}=fixture({
    pluginReaders:new Map([['Google Tasks',['googletasks']],['Slack',['slack']]]),
    refreshPluginAccounts:async()=>({googletasks:account}),
    accountRequest:async(key,path,data)=>{
      assert.equal(data,undefined);reads.push([key,path]);
      return {items:path==='list'?[{title:'Work',list:'private/id'}]:[{title:'Launch',detail:'Ready',url:'private/url'}]};
    },
    pluginApps:[{name:'Superset'}],pluginServers:{isServer:()=>true,preview:()=>({
      verify:()=>{if(!connected)throw Error('disconnected');},
      load:async()=>{reads.push('server');return {labels:['Sales'],count:4,token:'private/token'};}
    })}
  });
  const src=meeting.session(),{entries}=await src.discover(signal);
  assert.equal(reads.length,0);
  assert.ok(!entries.some(e=>e.tag==='slack'));
  const list=await src.read(entries.find(e=>e.tag==='googletasks').key,{},signal);
  const tasks=await src.read(list.items[0].key,{},signal);
  assert.equal(reads[1][1],'list?list=private%2Fid');
  assert.equal(tasks.tables[0].cells[1][0],'Launch');
  const server=await src.read(entries.find(e=>e.tag==='server').key,{},signal);
  assert.equal(server.tables[0].cells[1][0],'Sales');
  assert.doesNotMatch(JSON.stringify([entries,list,tasks,server]),/private\/|owner@example/);
  connected=false;account.connected=false;
  assert.throws(()=>server.verify(signal),/disconnected/);
  await assert.rejects(tasks.verify(signal),/changed/);
  for(const q of ['show our Google Tasks','present my Jira dashboard','show the self-hosted Superset plugin']){
    assert.equal(presentationIntent(q)?.sourceTag,'plugins');
  }
});

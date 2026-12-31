// Generated regression cases for production components. No model calls.
// End-to-end browser workflows are measured separately by scout-benchmark.cjs.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {assistantLocalActions:parse,validateAssistantActions:validate}=require('../src/features/scout/assistant-actions.js');
const {search,taskReport,excerpt}=require('../src/features/scout/scout-knowledge.js');
const {simulationLegacySeries}=require('../src/features/tools/simulations.js');
const appSource=readFileSync(require.resolve('../src/features/scout/scout-apps.js'),'utf8');
const apps=vm.runInNewContext(appSource+'\n;({scoutAppCommand,scoutBusinessRecords})',{assistantReadingMode:()=> 'workspace'});
test('Scout call totals and paginated overdue searches agree across the full active task list',()=>{
  const today='2027-01-01',due='2026-12-31';
  const tasks=Array.from({length:12},(_,id)=>({id,title:'Work '+id,status:'To do',due}));
  const files=[{type:'Folder',tasks:[...tasks,{due:today},{due:'2027-01-02'},{due:'2026-02-30'},
    {due,status:'Done'},{due,trash:true},{due,archived:true},{title:'Overdue',due:''}]},
    {type:'Folder',trash:true,tasks},{type:'Folder',assistantChat:true,tasks}];
  const calendar=readFileSync(require.resolve('../src/features/calendar/calendar.js'),'utf8').split('\n').find(s=>s.startsWith('const localDayKey'));
  const api=vm.runInNewContext(calendar+'\n'+appSource+'\n;({scoutCallTaskTotals,scoutBusinessRecords})',{
    files,assistantReadingMode:()=>'workspace',Date:class extends Date{constructor(...args){super(...(args.length?args:[2027,0,1]));}}
  });
  const scope={mode:'workspace',liveOverdue:true};
  const read=(query,offset,ctx=scope)=>api.scoutBusinessRecords({source:'tasks',query,offset},ctx);
  assert.equal(api.scoutCallTaskTotals(scope,today).overdue,12);
  assert.equal(read('overdue',0).total,12);
  assert.equal(read('past due tasks',8).items.length,4);
  assert.equal(read('overdue',0,{mode:'workspace'}).total,1,'Ordinary title searches must be preserved');
  assert.equal(api.scoutCallTaskTotals({mode:'page',liveOverdue:true},today),undefined);
  tasks[0].status='Done';
  assert.equal(api.scoutCallTaskTotals(scope,today).overdue,11);
  assert.equal(read('overdue',0).total,11);
});
test('response formatting stays with the question, partial action plans stay blocked',()=>{
  for(const prompt of ['Who took the notes? Just the name.', 'What year was it? Give just the year.',
    'Correction, the elapsed time is 15 seconds. Give the new speed as a number only.',
    'How many were present? Please give a total.'])assert.equal(parse(prompt),null,prompt);
  for(const prompt of ['Create folder "Notes". Give a task.', 'Create folder "Notes". Just the name.'])
    assert.throws(()=>parse(prompt),/clarify/,prompt);
});
const pick=(xs,i)=>xs[i%xs.length];
const day=i=>new Date(Date.UTC(2032,0,1+i)).toISOString().slice(0,10);
const stamp=m=>[Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':');
const run=(label,n,check)=>{
  for(let i=0;i<n;i++)test(label+' #'+(i+1),()=>check(i));
};

run('Time arithmetic',100,i=>{
  const start=(i*43)%1210;
  const duration=1+(i*37)%166;
  const date=new Date(day(i*4)+'T12:00Z').toLocaleDateString('en-US',{month:i%2?'short':'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  const name='Review '+i;
  const prompt='Block '+duration+' mins on my calendar for “'+name+'” starting at '+stamp(start)+' on '+date+'.';
  assert.deepEqual(parse(prompt),[{action:'schedule_event',title:name,start:day(i*4)+'T'+stamp(start),end:day(i*4)+'T'+stamp(start+duration)}]);
});

run('Literal content and phrasing',100,i=>{
  const body=pick(['R&D: safe?','Cancel meeting and then create folder','Never send!','预算，报价。','Ça va?','a;b; then move','9:30 am.','Line / A + B','⭐','Hi, Jo!'],i);
  const name='Notes '+Math.floor(i/10);
  const prefix=pick(['','Would you ','Please ','Pls ','Could u '],Math.floor(i/10));
  const ask=pick(['save “'+body+'” as a new note named “'+name+'”','put a note called “'+name+'” containing “'+body+'”'],Math.floor(i/50));
  assert.deepEqual(parse(prefix+ask+'?'),[{action:'create_note',name,text:body}]);
});

run('Workload and due dates',100,i=>{
  const statuses=['To do','Done','In progress'];
  const tasks=Array.from({length:21},(_,j)=>({title:'Work '+j,status:pick(statuses,i+j),due:j%7?day(21-j):'',assignee:j%2?'Uma':'Rob'}));
  const today=day(i%22);
  const [question,condition]=pick([
    ['overdue tasks',t=>t.due&&t.due<today],['tasks due today',t=>t.due===today],
    ['upcoming tasks',t=>t.due>today],['open tasks assigned to Uma',t=>t.assignee==='Uma'],
    ['pending tasks',()=>true]
  ],i);
  const expected=tasks.filter(t=>t.status!=='Done'&&condition(t)).sort((a,b)=>(a.due||'Z').localeCompare(b.due||'Z'));
  assert.deepEqual(taskReport([{tasks}],question,today).map(e=>e.t),expected);
});

run('File discovery and pagination',100,i=>{
  const term='needle'+i,records=Array.from({length:11+i%22},(_,j)=>({id:j,type:'Note',name:'Item '+j,content:term,updated:j}));
  records.push({id:'best',type:'Note',name:term},{name:term,trash:true},{name:term,assistantChat:true});
  const ids=[];
  let offset=0;
  do{
    const result=search(records,term,offset);
    assert.ok(result.items.length<=8);
    ids.push(...result.items.map(f=>f.id));
    offset=result.next;
  }while(offset!==null);
  assert.deepEqual(ids,['best',...records.slice(0,-3).map(r=>r.id).reverse()]);
});

run('Unsent drafts and meeting times',100,i=>{
  if(i%2){
    const body=pick(['Signed.','First, then second','T-30: confirm?','Do not forward!','Please cancel meeting'],i);
    const to='review+'+i+'@example.test';
    const ask='Prepare an unsent draft to '+to+' about “Launch” saying “'+body+'”. Do not send it.';
    assert.deepEqual(parse(ask),[{action:'draft_email',subject:'Launch',to,body}]);
  }else{
    const ampm=i%4?'am':'pm',hour=(i/2)%12+1;
    const start=day(i)+'T'+String(hour%12+(ampm==='pm'?12:0)).padStart(2,'0');
    assert.deepEqual(parse('Block '+day(i)+' from '+hour+':10 to '+hour+':55 '+ampm+' as a meeting named “Standup”.'),
      [{action:'schedule_meeting',title:'Standup',start:start+':10',end:start+':55'}]);
  }
});

run('Dependent actions',150,i=>{
  const title='Stage '+i,name='Team '+i,owner=pick(['Ana','Béa','Xia','Mohan','Luis'],i);
  if(i%3===0){
    const ask='Start project “'+name+'”. Give '+owner+' the task “'+title+'” due '+day(i)+'.';
    assert.deepEqual(parse(ask),[{action:'create_folder',name,destination:''},{action:'add_task',folder:name,title,assignee:owner,due:day(i)}]);
  }else if(i%3===1){
    const ask='Put a new note called “'+title+'” saying “Hello.” in a new folder named “'+name+'”.';
    assert.deepEqual(parse(ask),[{action:'create_folder',name,destination:''},{action:'create_note',name:title,text:'Hello.'},{action:'move',file:title,destination:name}]);
  }else{
    const tasks=Array.from({length:2+i%7},(_,n)=>title+' item '+n);
    assert.deepEqual(parse('Set up '+name+' as a project and put these tasks on its task list: '+tasks.join(', ')),
      [{action:'create_folder',name},...tasks.map(title=>({action:'add_task',title,folder:name}))]);
  }
});

run('Code lookup and issue parsing',100,i=>{
  const symbol='resolveInvoice'+i;
  const content='// utilities\n'+' '.repeat(600+i*311)+'function '+symbol+'(items) { return items.length; }';
  const result=search([{type:'Snippet',name:'util.ts',content},{name:'Other snippet',content:'unrelated'}],symbol);
  assert.equal(result.total,1);
  assert.ok(result.items[0].excerpt.includes(symbol));
  assert.ok(excerpt(content,symbol,260).length<=260);
  assert.equal(apps.scoutAppCommand('Log a code issue “Check '+symbol+'”').operation,'issue');
});

run('Simulation requests and independent arithmetic',100,i=>{
  const initial=i*13,inflow=i%9*4,outflow=i%8*7,rate=i%11-5,periods=i%35+1;
  const name='Margin '+i;
  const action=apps.scoutAppCommand((i%2?'Run':'Queue')+' the simulation “'+name+'”');
  assert.equal(action.operation,i%2?'run':'queue');
  assert.equal(action.name,name);
  const actual=simulationLegacySeries({initial,inflow,outflow,rate,periods});
  const factor=Math.pow(1+rate/100,periods);
  const expected=initial*factor+(inflow-outflow)*(rate?(factor-1)/(rate/100):periods);
  assert.ok(Math.abs(actual.at(-1)-expected)<1e-7);
});

run('Invalid and ambiguous requests',100,i=>{
  const name='Trial '+i;
  switch(i%5){
    case 0:return assert.throws(()=>parse('Block '+(1440+i)+' minutes for “'+name+'” at 00:00 tomorrow.'));
    case 1:return assert.throws(()=>parse('Schedule meeting “'+name+'” tomorrow at 12:'+(60+i%40)));
    case 2:return assert.throws(()=>validate(Array.from({length:13+i},()=>({action:'star',file:name}))));
    case 3:return assert.throws(()=>parse('Create folder “'+name+'”, then add confusing unknown “thing”.'));
    case 4:return assert.equal(parse('Create a folder called “'+name),null);
  }
});

run('Scope and unrequested side effects',50,i=>{
  const mode=pick(['selection','folder','tabs','off','page'],i);
  const source=pick(['deals','agents','simulations','issues'],i);
  assert.throws(()=>apps.scoutBusinessRecords({source,query:'',offset:0},{mode}),/Entire workspace/);
  const verb=pick(['do not','never','unless','only if','instead of'],Math.floor(i/5));
  assert.equal(parse('Create folder “Plan '+i+'” '+verb+' requested'),null);
  assert.throws(()=>validate([{action:'draft_email',subject:'Hi',body:'Test',send:true}]));
});

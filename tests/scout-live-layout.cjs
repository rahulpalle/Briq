const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {plan}=require('node:vm').runInThisContext('(()=>{'+readFileSync(join(__dirname,'../src/features/scout/scout-live-views.js'),'utf8')+';return scoutLiveViews})()');

const core=['Mail','CRM','Calendar','Tasks'];
let checks=0;
const check=(text,before,expected,history=core,previous=[])=>{
  const action=plan(text,before,history,previous);
  assert.deepEqual(action?.views,expected,text+' from '+before);
  checks++;
};
check('Show my Home hub and Chats',[],['Home','Chats']);
check('Show chat history and the hub screen',[],['Chats','Home']);
check('Add Bots alongside them',['Mail','Calendar'],['Mail','Calendar','Bots']);
assert.ok(plan('Add Bots alongside them',core).notice);
function permutations(list){
  return list.length?list.flatMap(n=>permutations(list.filter(m=>m!==n)).map(rest=>[n,...rest])):[[]];
}
const layouts=[...new Map(permutations(core).flatMap(items=>items.map((_,i)=>items.slice(0,i+1))).map(a=>[a.join(),a])).values()];
for(const before of [[],...layouts]){
  for(const after of layouts)check('Hey Scout, show me only '+after.join(' and ')+'.',before,after);
  for(const key of core){
    check('Add '+key,before,[...new Set([...before,key])]);
    for(const suffix of ['alongside them','next to both of them','beside the existing panes','with the others']){
      check('Add '+key+' '+suffix,before,[...new Set([...before,key])]);
    }
    if(before.length)check('Close '+key,before,before.filter(p=>p!==key));
    check('Keep only '+key,before,[key]);
  }
  for(let n=1;n<=4;n++)check('Go back to '+n+' views',before,[...new Set([...before,...core])].slice(0,n));
}
for(const [text,after] of [
  ['Open mail, CRM, calendar, and tasks',core],
  ['Go from four views to two', ['Mail','CRM']],
  ['Cross-check my emails from Noah against the calendar for Friday', ['Mail','Calendar']],
  ['Compare my upcoming meetings and open tasks', ['Meetings','Tasks']],
  ['Switch from tasks to docs', ['Mail','CRM','Calendar','Docs']],
  ['Show me how my schedule lines up with the deadline for these tasks',['Calendar','Tasks']],
  ['Review my calendar, CRM and emails for tomorrow',['Calendar','CRM','Mail']],
  ['Put CRM next to mail', ['Mail','CRM']],
  ['Open a fourth view for tasks',core],
  ['show my inbox alongside my calendar',['Mail','Calendar']],
  ['show me CRM and tasks side by side',['CRM','Tasks']],
  ['Just the calendar',['Calendar']],
  ['keep only the second and fourth views',['CRM','Tasks']],
  ['close everything except my mail and tasks',['Mail','Tasks']],
  ['bring up my agenda and to-do list',['Calendar','Tasks']],
  ['swap the first and last views',['Tasks','CRM','Calendar','Mail']],
  ['replace CRM with Notes',['Mail','Notes','Calendar','Tasks']],
  ['move Calendar to the front',['Calendar','Mail','CRM','Tasks']],
  ['compare my emails with my calendar',['Mail','Calendar']],
  ['Switch to one view',['Mail']],['Back to the call',[]],['close all screens',[]],
  ['Remove the second screen',['Mail','Calendar','Tasks']],
  ['go back to the previous layout',['CRM','Mail']],
])check(text,core,after,core,['CRM','Mail']);
for(const text of ['add Notes','open mail, CRM, calendar, tasks and docs','give me five views','show 5 screens']){
  assert.ok(plan(text,core)?.notice,text);checks++;
}
for(const text of ['Write an email about the calendar','Show me my inbox','Read my recent emails','Go over my recent emails',
 'Open the third email','send it','Subject: mail and tasks','Remember to close mail and tasks','Delete the second email',
 'Do not show the calendar','Show mail and https://example.test','Open an email from Tasks','Go back','Open Gmail','Show unread emails',
 'Draft a message to CRM','add another paragraph about meetings','Read the second email','Open the second','Compare calendar without email','Confirm send','Sort by subject descending']){
  assert.ok(!plan(text,core),text);checks++;
}
console.log('PASS',checks,'layout and command checks including',layouts.length,'ordered layouts');

const supported=[...core,'Meetings','Notes','Messages','Docs','Sheets','Slides','Files'];
const start=checks;
function checkSets(order){
  if(order.length)check('Show only '+order.join(' and '),[],order);
  if(order.length<4)for(const name of supported)if(!order.includes(name))checkSets([...order,name]);
}
checkSets([]);
console.log('PASS',checks-start,'additional explicit layout requests for',supported.length,'destinations');

const splitStart=checks;
const destinations=[...supported,'Bots','Skills','Automations','Triggers','Code','Simulations','Organizations',
  'Plugins','Forms','Drawings','Charts','Databases','Activity','Snippets','PDFs','Space','Shared','Starred','Chats','Home','Trash'];
for(const base of destinations){
  for(const dest of destinations){
    const next=[...new Set([base,dest])];
    check('Open '+dest+' in split screen',[base],next);
    check('Can you show me '+dest+' side-by-side?',[base],next);
    check('Split the screen with '+dest,[base],next);
    check('Open '+base+', then open '+dest+' in split view',[],next);
  }
}
for(const [text,after] of [
  ['Also, open my bots',['Mail','Bots']],
  ['Now open calender in splitscreen',['Mail','Calendar']],
  ['Open mail. Then open calendar in split-screen.',['Mail','Calendar']],
  ['Hey Scout, can you open my calendar in a split view please?',['Mail','Calendar']],
  ['Open the calendar, in split screen',['Mail','Calendar']],
  ['Open calendar on the other side',['Mail','Calendar']],
  ['Put calendar on the left',['Calendar','Mail']],
  ['Open mail on the left and bots on the right',['Mail','Bots']],
  ['Open bots in split screen with Mail',['Mail','Bots']],
  ['Open calendar in split screen and keep Mail open',['Mail','Calendar']],
  ['Now open my AI agents in the right panel',['Mail','Bots']],
  ['Keep Mail open and show my bots beside it',['Mail','Bots']],
  ['Open another split with my agents',['Mail','Bots']],
  ['Open bots and my calendar side by side',['Bots','Calendar']],
  ['Open calendar next to the inbox',['Mail','Calendar']],
  ['Open mail and then split screen with calendar',['Mail','Calendar']],
  ['Open mail then open calendar in splitscreen and then bots',['Mail','Calendar','Bots']],
  ['Open Bots',['Bots']],
  ['Open Calendar',['Calendar']]
])check(text,['Mail'],after);
for(const [text,after] of [
  ['When am I free next week?',['Calendar']],
  ['Show my availability beside it',['Mail','Calendar']],
  ['Create a task to review the proposal in split screen',['Mail','Tasks']],
  ['Make a new bot for project reports',['Bots']],
  ['Schedule a meeting for tomorrow',['Calendar']],
  ['What’s on my calendar tomorrow?',['Calendar']],
  ['Compare my active bots and my tasks',['Bots','Tasks']],
  ['Show my upcoming meetings beside it',['Mail','Meetings']],
  ['Check my calendar for Friday in split screen',['Mail','Calendar']],
  ['Open Calendar in split screen and check my availability',['Mail','Calendar']],
  ['Open Mail and look at my calendar',['Mail','Calendar']],
  ['Check my bots alongside my inbox',['Bots','Mail']],
  ['Show my open tasks and upcoming meetings',['Tasks','Meetings']]
]){
  check(text,['Mail'],after);
  assert.equal(plan(text,['Mail']).review,true,'Must also forward task: '+text);
}
for(const text of ['Open the second email','Open new email','Open trash','Show starred','Check my latest emails',
  'Show me the email about calendar and bots','Do not open Bots in split screen',
  'Send an email about bots and tasks','Write "Open Mail then Calendar in split screen"',
  'Subject: calendar and bots in split screen','Show me bots without mail','Open https://example.test in split screen',
  'Show me calendar and https://example.test','What is the weather at home?','Show me an example of code']){
  assert.ok(!plan(text,['Mail']),text);checks++;
}
assert.ok(plan('Open bots in split screen',core).notice);
assert.ok(plan('Open bots in split screen',['Mail']).additive);
assert.ok(!plan('Open second view in split screen',core)?.additive);
console.log('PASS',checks-splitStart,'split, task and routing checks across',destinations.length,'destinations');

{
  const mixed=['Visual 1','Mail','Visual 2','Visual 3'];
  const visuals=new Map([['Visual 1',{visual:{name:'Break-even',title:'Cost model',type:'canvas'}}],
    ['Visual 2',{visual:{name:'Code',type:'lab'}}],['Visual 3',{visual:{name:'Plan',type:'board'}}]]);
  const run=(text,active=mixed,options={})=>plan(text,active,[],mixed,{visuals,...options});
  const verify=(text,indices,active=mixed,opts)=>assert.deepEqual(run(text,active,opts)?.views,indices.map(i=>mixed[i]),text);
  for(const verb of ['Dismiss','Close','Take away','Get rid of','Remove','Hide','Drop','Shut down','Stop showing']){
    for(const [label,i] of [['break even',0],['Cost model',0],['mail',1],['Code',2],['plan',3],['the top right',1],['bottom-left pane',2],['the last one',3]])
      verify('Hey Scout, can you '+verb+' '+label+' please?',[0,1,2,3].filter(n=>i!==n));
    verify(verb+' all the screens',[]);
    verify(verb+' screens 1 and 3',[1,3]);
  }
  verify('Keep only the Code and Mail panels',[2,1]);
  verify('Close everything except the plan and break even',[3,0]);
  verify('Get rid of all the visualS',[1]);
  verify('Close the other screens',[2],mixed,{focus:mixed[2]});
  verify('Take the board off my screen',[0,1,2]);
  verify('Dismiss this pane',[0,2,3],mixed,{focus:'Mail'});
  verify('Hide the bottom left',[0,1,2],mixed,{shown:[mixed[1],mixed[2],mixed[3],mixed[0]]});
  verify('Close bottom right',[0,1],mixed.slice(0,3));
  verify('Close top right',[0,2],mixed.slice(0,3));
  verify('Close bottom',[0],mixed.slice(0,2),{stacked:true});
  verify('Go back to the orb',[]);
  verify('Restore previous layout',[0,1,2,3],[]);
  for(const text of ['Never close Code','Do not close Mail','Remove a calendar event','Close the third email','Draft a message saying close Code','Hide the cost of materials','Remove this card','Close screens 1 and 9','Close everything except Physics','Close the right screen'])
    assert.equal(run(text)?.views,undefined,text);
  console.log('PASS mixed generated and native layouts, grid positions, named Code, scoped dismissals and negative commands');
}

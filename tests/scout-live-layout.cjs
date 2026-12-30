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
function permutations(list){
  return list.length?list.flatMap(n=>permutations(list.filter(m=>m!==n)).map(rest=>[n,...rest])):[[]];
}
const layouts=[...new Map(permutations(core).flatMap(items=>items.map((_,i)=>items.slice(0,i+1))).map(a=>[a.join(),a])).values()];
for(const before of [[],...layouts]){
  for(const after of layouts)check('Hey Scout, show me only '+after.join(' and ')+'.',before,after);
  for(const key of core){
    check('Add '+key,before,[...new Set([...before,key])]);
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

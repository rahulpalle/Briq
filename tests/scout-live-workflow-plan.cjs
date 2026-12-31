const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const source=name=>readFileSync(require.resolve('../src/features/scout/scout-live-'+name+'.js'),'utf8');
const [views,workflows,mailRead,mailIntent]=require('node:vm').runInThisContext('(()=>{'+source('views')+'\n'+source('workflows')+
  '\n'+source('mail').split('window.createScoutLiveMail=')[0]+
  ';return [scoutLiveViews,scoutLiveWorkflows,scoutCallMailRead,scoutMailIntent]})()');
let checks=0;
const router=(active=[])=>{
  const workflow=workflows.create({mailRead,views:{active,displayed:active}});
  return text=>{
    const input=workflows.normalize(text,active);
    return workflow.prepare(input)||workflows.mailSequence(input)||workflow.plan(input)||workflow.suggest(input,views.plan(input,active));
  };
};
for(const name of views.names){
  const route=router([name]);
  if(name!=='Mail'){
    for(const [text,kind] of [
      ['Scroll down','scroll'],['Scroll '+name+' to the bottom','scroll'],
      ['Show the visible results in '+name,'read'],['Search '+name+' for example','search'],
      ['Clear the search in '+name,'search'],['Open the second result in '+name,'item'],
      ['Highlight the first one','item'],['Select the previous result','item'],
      ['Point to the next item','item'],['Open that one','item']
    ]){
      const plan=route(text);
      assert.equal(plan?.actions?.[0]?.kind,kind,name+' '+text);
      assert.deepEqual(plan.views,[name]);
      checks++;
    }
  }
  for(const text of ['Send this email','Confirm send','Subject: open the first task','Body: Show my CRM and calendar',
    'Type open the second result','Delete the last one','Say open CRM','Archive it','Never open Tasks',
    'Don’t open CRM or Mail','Write “show CRM and Calendar”','Reply saying open my Calendar',
    'Search CRM for Noah then send the report','Show the second email','Go over my recent emails',
    'Find emails about Calendar','Search Mail for CRM','Draft an email about tasks and calendar']){
    assert.ok(!route(text)?.actions && !route(text)?.views?.length,name+' '+text);
    checks++;
  }
  const shifted=router([name,...views.names.filter(n=>n!==name).slice(0,3)])('Move it to the right');
  assert.equal(shifted.views.at(-1),name);checks++;
}
for(const [input,names] of [
  ['Plan my day',['Calendar','Tasks']],
  ['What does my day look like?',['Calendar','Tasks']],
  ['What meetings do I have tomorrow?',['Calendar']],
  ['When do I have open slots?',['Calendar']],
  ['Review my pipeline',['CRM']],
  ['Go over my recent emails and organize my day',['Mail','Calendar','Tasks']],
  ['Compare email, Calendar, CRM and Tasks',['Mail','Calendar','CRM','Tasks']],
  ['Turn this email into a task',['Mail','Tasks']],
  ['Take this email and create a task',['Mail','Tasks']],
  ['Prepare a project with tasks and a calendar event',['Tasks','Calendar']],
  ['Schedule a meeting',['Calendar']],['Add a task',['Tasks']],['Create a chart',['Charts']],
  ['Set up an automation',['Automations']],['Review messages and calendar',['Messages','Calendar']]
]){
  const plan=router()(input);
  assert.equal(plan?.review,true,input);
  assert.deepEqual(plan.views,names,input);checks++;
}
for(const phrase of ['Hey, can you show me my emails?', 'Show me the screen for my emails.',
    'Can I see my emails on screen?', 'Switch this chat to the email screen.']){
  assert.match(workflows.normalize(phrase),/^show (?:me )?(?:my |the )?emails?[.!?]*$/i);checks++;
}
assert.deepEqual(router(['Mail'])('Now add the calendar to this screen.').views,['Mail','Calendar']);
assert.deepEqual(router()('Search my inbox for invoices and check my calendar'),
  {views:['Mail','Calendar'],search:'Search my inbox for invoices'});
for(const text of ['Search Mail for "launch and open CRM"','Search emails for Joy and send a draft',
    'Subject: show the screen for my emails','Confirm send.','Body: open calendar on screen']){
  assert.equal(workflows.normalize(text),text);
  assert.ok(!workflows.mailSequence(text));checks+=2;
}
checks+=2;
const grid=['Mail','Calendar','Bots','Tasks'];
assert.ok(router(grid)('Text Sam saying check Mail').notice);checks++;
for(const phrase of ['Add a task','Schedule a meeting','Create a calendar event']){
  assert.deepEqual(router(grid)(phrase).views,grid);checks++;
}
for(const phrase of ['Send a message to Noah saying open my Calendar','Text Sam saying check Mail','DM Ava']){
  const result=router(['Calendar'])(phrase);
  assert.deepEqual(result.views,['Calendar','Messages']);
  assert.ok(result.review && !result.actions);
  checks+=2;
}
assert.equal(mailIntent('Search my inbox for Avery',true).folder,'inbox');checks++;
for(const phrase of ['Show four views','Show me all four in a grid','Open a two-by-two grid',
  'Open Mail Calendar Bots and Tasks in a 2 by 2 grid','Show my mail calendar bots and tasks',
  'Split my screen into 4. Mail, Calendar, Bots, and Tasks.', 'Show my email, calendar, bots and tasks in four views']){
  const plan=router()(phrase);
  assert.deepEqual(plan?.views,grid,phrase);
  assert.ok(!plan.review,phrase);checks+=2;
}
for(const [phrase,app,value] of [
  ['Open the first event on my calendar','Calendar','first'],
  ['Open the first meeting in Calendar','Calendar','first'],
  ['Click on the Research analyst bot','Bots','Research analyst'],
  ['Open the task called “Prepare weekly update”','Tasks','Prepare weekly update'],
  ['Open my 4:30 meeting','Calendar','4:30'],
  ['Open the first one in the bottom right','Tasks','first'],
  ['Open Research analyst in Bots','Bots','Research analyst'],
  ['Open Design review with Noah on my calendar','Calendar','Design review with Noah'],
  ['Open it in the bottom left','Bots','it']
]){
  const plan=router(grid)(phrase),action=plan?.actions?.[0];
  assert.deepEqual(plan?.views,grid,phrase);
  assert.equal(action?.name,app,phrase);
  assert.equal(action.term || action.index,value,phrase);checks+=3;
}
assert.equal(workflows.normalize('Open the second one in the top left',grid),'Open second email');
assert.equal(router([...grid].reverse())('Open the first one in the top left').actions[0].name,'Tasks');
assert.deepEqual(router(['Mail'])('Open Calendar in here').views,['Mail','Calendar']);
for(const phrase of ['Open the second event in Tasks','Open the Research analyst bot and run it',
  'Open a task called Launch then delete it','Subject: Open the first one in the bottom right',
  'Open the first item in the bottom right']){
  assert.ok(!router(['Mail','Tasks'])(phrase)?.actions,phrase);checks++;
}
checks+=3;
// Page names also work in questions and as the second step in a request.
for(const name of views.names){
  for(const prefix of ['Review my ', 'What is new in my ', 'Summarize my ', 'What do I have in ', 'Any updates in my ']){
    const prompt=prefix+name+'?';
    const routed=router()(prompt)?.views || (mailIntent(prompt,false)?.kind==='review'?['Mail']:null);
    assert.deepEqual(routed,[name],prompt);checks++;
  }
  const compare=router()('Find the email from Noah and compare it with my '+name);
  assert.deepEqual(compare.views,[...new Set(['Mail',name])],name);
  assert.equal(compare.source,'Mail');checks+=2;
  if(name==='Mail')continue;
  const split=router()('Show '+name+' and Mail, then read the first email');
  assert.deepEqual(split?.views,[name,'Mail'],name);
  assert.equal(split?.actions?.at(-1)?.intent?.op,'read',name);checks+=2;
}
for(const a of views.names)for(const b of views.names){
  if(a===b)continue;
  for(const [command,target] of [
    ['Show '+a+' and '+b+' then open the first result in '+b,b],
    ['Open '+a+' and '+b+' then select the first result in '+a,a]
  ]){
    if(target==='Home')continue;
    const plan=router()(command);
    assert.deepEqual(plan?.views,[a,b],command);
    assert.equal(plan.actions?.at(-1)?.name,target,command);
    checks++;
  }
}
// An intent can mention several apps, even when it never names their UI.
for(const [phrase,pages] of [
  ['Do I have any conflicts next week?',['Calendar']],
  ['When can I meet with Sarah?',['Calendar']],
  ['What do I need to get done before Friday?',['Tasks']],
  ['Anything overdue?',['Tasks']],
  ['Who do I need to follow up with in my pipeline?',['CRM']],
  ['Which customers are in proposal?',['CRM']],
  ['Any unread messages in Slack?',['Messages']],
  ["What's new in Discord?",['Messages']],
  ['Catch me up on my inbox and deadlines',['Mail','Tasks']],
  ["Check my unread emails and see when I'm free tomorrow",['Mail','Calendar']],
  ['Schedule a meeting tomorrow and create a follow-up task',['Calendar','Tasks']],
  ['Summarize my inbox, today’s events, and outstanding tasks',['Mail','Calendar','Tasks']],
  ['What did I miss in Slack and my email?',['Messages','Mail']],
  ['What time is my next call?',['Calendar']],
  ['Create a task called Review calendar and email the team',['Tasks']],
  ['What tasks are due after my next meeting?',['Tasks','Calendar']],
  ['Check my tasks, Slack, calendar and inbox',['Tasks','Messages','Calendar','Mail']]
]){
  const result=router()(phrase);
  assert.deepEqual(result?.views,pages,phrase);
  assert.equal(result.review,true,phrase);checks+=2;
}
for(const [phrase,expected] of [
  ['Show Mail and Calendar then open the second email',['view:Mail','view:Calendar','mail:Mail']],
  ['Open the second email and the first task',['mail:Mail','item:Tasks']],
  ['Open Mail and Calendar, then search Bots for research and open the first result',['view:Mail','view:Calendar','search:Bots','item:Bots']],
  ['Show all four panes and open the second email',['view:Mail','view:Calendar','view:Bots','view:Tasks','mail:Mail']],
  ['Search Mail for Noah then open the first result',['mail:Mail','mail:Mail']],
  ['Open the second task and then the first event',['item:Tasks','item:Calendar']]
]){
  const result=router()(phrase);
  assert.deepEqual(result?.actions?.map(a=>a.kind+':'+a.name),expected,phrase);
  assert.ok(!result.review,phrase);checks+=2;
}
for(const [phrase,expected] of [
  ['Open the first email and summarize it',['Mail']],
  ['Find the email from Noah and look up his details in CRM',['Mail','CRM']],
  ['Open the Research analyst bot then tell me what it does',['Bots']],
  ['Open the second task and check my calendar',['Tasks','Calendar']],
  ['Open the second email and draft a reply',['Mail']]
]){
  const result=router()(phrase);
  assert.deepEqual(result?.views,expected,phrase);
  assert.equal(result.source,expected[0]);
  assert.equal(result.review,true);checks+=3;
}
assert.deepEqual(router(['Tasks','Calendar'])('What about tomorrow?').views,['Tasks','Calendar']);
assert.deepEqual(router(['Mail'])('And my tasks?').views,['Mail','Tasks']);
assert.deepEqual(router(['Mail'])('Put that next to my calendar').views,['Mail','Calendar']);
assert.deepEqual(router(['Mail'])('Turn that into a task and schedule time for it').views,['Mail','Tasks','Calendar']);
assert.ok(router(grid)('And CRM?').notice);checks+=5;
for(const phrase of ['Open the second email then send it','Open Mail then delete the first message',
  'Search tasks for weekly and run a bot','Open a task then approve it','Search Mail for “Noah and open CRM”',
  'Open the second email, then archive it','Open the first task and delete it','Look up his company in CRM']){
  assert.ok(!router(grid)(phrase)?.actions,phrase);checks++;
}
for(const phrase of ['What is a CRM?','What is the weather?','Summarize my inbox without opening it',
  'No screens please. Check my calendar','Chat only, find the first task',
  'Use the visible controls to change the task filter to Completed']){
  assert.ok(!router(grid)(phrase)?.views,phrase);checks++;
}
const route=router(['CRM','Calendar']);
assert.deepEqual(route('Create a task for this').views,['CRM','Tasks']);
assert.deepEqual(route('Search bots for analyst in split screen').views,['CRM','Calendar','Bots']);
assert.deepEqual(route('Show next week in Calendar then switch to month view').actions.map(a=>a.kind),['date','filter']);
assert.deepEqual(route('Open CRM then search for Noah and open it').actions.map(a=>a.kind),['view','search','item']);
assert.ok(route('Compare Mail and Calendar and Tasks and CRM and Bots').notice);
assert.ok(!route('Open the first item then delete it')?.actions);
assert.ok(!route('Search Docs for launch and send a message')?.actions);
assert.ok(!route('Try again'));
console.log('PASS',checks+8,'call routing, cross-app context and negative checks');

// Spoken prefaces can accompany literal names. Never split a quoted
// catalog name on "and", or interpret an exact file name as an action.
{
  const read=path=>readFileSync(require.resolve('../'+path),'utf8');
  const directory=read('vendor/plugin-directory.js')+'\n'+read('src/features/plugins/plugins.js').split('let pluginAccounts =')[0];
  const files=[{id:'first',type:'Doc',name:'Research and planning'},
    {id:'second',type:'Folder',name:'Research'},{id:'legacy',type:'Space',name:'Design'}];
  let readable=true;
  const [apps,resolve]=require('node:vm').runInNewContext(
    directory+'\n'+source('views')+'\n'+source('workflows')+
    '\n;[pluginApps,scoutLiveWorkflows.create({views:{active:[],displayed:[]},canRead}).plan]',
    {files,canRead:()=>readable,isContainer:f=>['Folder','Space'].includes(f.type),
      window:{addEventListener(){}},workspaceStorage:{getItem:()=>null}});
  for(const app of apps){
    const action=resolve('Hey Scout, can you open the "'+app.name+'" plugin?')?.actions?.[0];
    assert.equal(action?.kind,'catalog',app.name);
    assert.equal(action.term,app.name);
  }
  for(const [phrase,id] of [['Can you open the file named "Research and planning"?','first'],
    ['Scout, open the Space named Research','second'],['Please show my Space called Design','legacy']]){
    assert.equal(resolve(phrase)?.actions?.[0]?.fileId,id,phrase);
  }
  assert.ok(!resolve('Do not open the "Shopify" plugin')?.actions);
  files.push({id:'other',type:'Space',name:'Research'});
  assert.match(resolve('Open the space named Research').notice,/More than one/);
  readable=false;
  assert.ok(!resolve('Open the space named Research')?.notice);
  assert.ok(!resolve('Open the file named Research and planning')?.actions?.[0]?.fileId);
  console.log('PASS spoken names for',apps.length,'plugins, workspace file, current and legacy Space, duplicates and scope');
}

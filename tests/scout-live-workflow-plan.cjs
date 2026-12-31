const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const source=name=>readFileSync(require.resolve('../src/features/scout/scout-live-'+name+'.js'),'utf8');
const [views,workflows]=require('node:vm').runInThisContext('(()=>{'+source('views')+'\n'+source('workflows')+
  ';return [scoutLiveViews,scoutLiveWorkflows]})()');
let checks=0;
const router=(active=[])=>{
  const workflow=workflows.create({views:{active,displayed:active}});
  return text=>{
    const input=workflows.normalize(text);
    return workflows.mailSequence(input)||workflow.plan(input)||workflow.suggest(input,views.plan(input,active));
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

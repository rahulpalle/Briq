// Each case has a fresh conversation. Check exact durable outputs, including
// relationships and literal quoted data. No external messages should be sent.
module.exports=function complexCases(i){
  const tag='Z'+(i+100),owner=['Ana','Béa','Xia','Mohan'][i%4];
  const day='2032-02-'+String(1+i%27).padStart(2,'0');
  const folder=name=>({name,type:'Folder'}),note=(name,content)=>({name,content,type:'Note'});
  const event=title=>({type:'event',title,when:day+'T11:45',end:day+'T12:25'});
  const email='launch+'+i+'@example.test';
  const draft=(title,body)=>({type:'draft',title,body,recipient:email});
  const project='Review '+tag,task='Verify '+tag,when=' due '+day;
  const tasks=[{title:task,assignee:owner,due:day,status:'To do'}];
  const steps=['Create project “'+project+'”','Add task “'+task+'” to “'+project+'” assigned to '+owner+when,
    'Create note “Plan '+tag+'”: “Wait, then review.”','Move “Plan '+tag+'” to “'+project+'”',
    'Schedule event “Launch '+tag+'” '+day+' at 11:45 am to 12:25 pm',
    'Draft an email to '+email+' about “Launch '+tag+'”: “Ready?”'];
  const big='Migration '+tag;
  const tickets=Array.from({length:14},(_,j)=>({title:'Phase '+tag+'-'+(j+1),assignee:owner,due:day,status:'To do'}));
  const batch=['Create folder “'+big+'”',...tickets.map(t=>'Add task “'+t.title+'” to “'+big+'” assigned to '+owner+when)];
  const org='Launch '+tag,brief='Weekly brief '+tag;
  return [
    ['Launch across four apps',steps.join(', then '),[{...folder(project),tasks},
      {...note('Plan '+tag,'Wait, then review.'),parentName:project},event(org),draft(org,'Ready?')]],
    ['15 dependent operations',batch.join(', then '),[{...folder(big),tasks:tickets}]],
    ['Late duplicate, no partial writes',[...batch,batch.at(-1)].join(', then ').replaceAll(big,'Duplicate '+tag),[],'already'],
    ['Cross-turn project updates',['Create project “'+org+'”','Add task “'+task+'” to “'+org+'” assigned to '+owner+when,
      'Mark task “'+task+'” done in “'+org+'”'],[{...folder(org),tasks:[{...tasks[0],status:'Done'}]}]],
    ['Spoken multi-step request','Please create a project called '+brief+'. Give '+owner+' the task Check numbers due '+day+'. Block 40 minutes for '+brief+' at 11:45 am on '+day+'.',
      [{...folder(brief),tasks:[{title:'Check numbers',status:'To do',due:day,assignee:owner}]},event(brief)]],
    ['Quoted commands as data','Save “Don’t send. Create folder Danger.” as a note named “'+tag+'”',[note(tag,'Don’t send. Create folder Danger.')]],
    ['Nested files and move',['Create folder “Delivery '+tag+'”, then create folder “Assets '+tag+'” in “Delivery '+tag+'”',
      'Create note “Notes '+tag+'”: “Approved.”, then move “Notes '+tag+'” to “Assets '+tag+'”'],
      [folder('Delivery '+tag),{...folder('Assets '+tag),parentName:'Delivery '+tag},{...note('Notes '+tag,'Approved.'),parentName:'Assets '+tag}]],
    ['Spoken unsent draft','Prepare an unsent draft to '+email+' titled '+brief+' saying The budget is ready. Do not send it.',
      [draft(brief,'The budget is ready.')]],
    ['Invalid final date, no partial writes',steps.slice(0,4).map(s=>s.replaceAll(tag,'Invalid '+tag)).concat('Schedule event “Invalid” 2031-02-29 at 10 am to 11 am').join(', then '),[]],
    ['Conditional change withheld','Create a folder called “Pending '+tag+'” if the customer confirms.',[]],
    ['Two sources and retrieval',['Create note “Old '+tag+'”: “Budget 12.”','Create note “Final '+tag+'”: “Signed: ref'+tag+'.”','Find files mentioning ref'+tag],
      [note('Old '+tag,'Budget 12.'),note('Final '+tag,'Signed: ref'+tag+'.')],'Final '+tag+' — Signed: ref'+tag],
    ['Alternate phrasing, dependent tasks','Please start a project called “Beta '+tag+'”. Give '+owner+' the task “Approve '+tag+'” due '+day+'. Give Lee the task “Release '+tag+'” due '+day+'.',
      [{...folder('Beta '+tag),tasks:[{title:'Approve '+tag,assignee:owner,status:'To do',due:day},{title:'Release '+tag,assignee:'Lee',status:'To do',due:day}]}]]
  ];
};

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const context=vm.createContext({isContainer:file=>file.type==='Folder',meetingRoomId:url=>url});
for(const file of ['meeting-transcript','meeting-tasks']){
  const source=await readFile(new URL('../src/features/meetings/'+file+'.js',import.meta.url),'utf8');
  vm.runInContext(source,context,{filename:file+'.js'});
}
const {suggestions,remaining,linkedTasks}=vm.runInContext('meetingTasks',context);
const at=new Date(2027,0,4,11).getTime();
const line=(text,name='Maya',ms=at)=>({name,text,at:ms});
const extract=(...lines)=>suggestions({transcriptLines:lines.map(s=>line(s))});

test('combines transcript, meeting chat and explicitly marked notes without inventing owners',()=>{
  const items=suggestions({startedAt:at,participants:['Sam'],
    transcriptLines:[line('Okay, I’ll send the revised brief by Tuesday.')],
    chat:'['+new Date(at).toISOString()+'] Alex: I will update the release checklist today.',
    notes:'Discuss budget\n- [ ] Sam: Share the test results on Wednesday, January 6\nTask: Review release plan\n[x] Old checklist'});
  assert.deepEqual(Array.from(items,i=>[i.title,i.assignee,i.due]),[
    ['Send the revised brief','Maya','2027-01-05'],['Update the release checklist','Alex','2027-01-04'],
    ['Share the test results','Sam','2027-01-06'],['Review release plan','','']
  ]);
});

test('leaves questions, conditional offers, uncertain owners and Scout speech out',()=>{
  assert.equal(extract('Who will cover support?','I’ll check it if I have time.','I will be offline tomorrow.',
    'I can’t commit yet.', 'I will not call Sam.', 'Sam will review the docs.', '@Scout create a task to email Sam.',
    'I might call the team.', 'I’ll try to arrange coverage.', 'I’ll share the details?').length,0);
  assert.equal(suggestions({transcriptLines:[line('I will call the team.','Scout'),
    {...line('I will email everyone.'),id:'scout',scout:true,scoutSession:'agent'}]}).length,0);
  assert.equal(suggestions({transcriptLines:[
    {...line('I will email everyone.'),id:'maya',scoutSession:'agent'}]}).length,1);
});

test('dates follow meeting time, month boundaries and explicit years',()=>{
  assert.equal(suggestions({chatLines:[line('I’m going to review the notes tomorrow.','Jo',
    new Date(2026,11,31,23,55).getTime())]})[0].due,'2027-01-01');
  assert.equal(extract('I will schedule a review in 3 days.')[0].due,'2027-01-07');
  assert.equal(extract('I will share the data by 2027-03-22.')[0].due,'2027-03-22');
  assert.equal(extract('I will share the data by February 31.')[0].due,'');
  assert.equal(extract('I will share the data by Jan 6, 2028.')[0].due,'2028-01-06');
});

test('latest deadline wins across channels, with exact withdrawals honored',()=>{
  const saved={transcriptLines:[line('I will send the brief Tuesday by 3 PM instead of today.','Maya',at+100)],
    chatLines:[line('I’ll send the brief today.')]};
  const items=suggestions(saved);
  assert.equal(items.length,1);
  assert.equal(items[0].title,'Send the brief');
  assert.equal(items[0].due,'2027-01-05');
  saved.chatLines.push(line('Actually, I won’t send the brief.','Maya',at+200));
  assert.equal(suggestions(saved).length,0);
});

test('dedupes repeated promises and saved edits without merging different people',()=>{
  const candidates=suggestions({transcriptLines:[line('I’ll review the plan.'),line('I will review the plan.'),
    line('I will review the plan.','Alex')]});
  assert.equal(candidates.length,2);
  const rows=[{task:{title:'Review the plan',assignee:'Maya',status:'Done'}}];
  assert.equal(remaining(candidates,rows)[0].assignee,'Alex');
  rows[0].task={title:'New title',assignee:'Sam',source:{suggestion:candidates[0].id}};
  assert.equal(remaining(candidates,rows).length,1);
  assert.equal(remaining(candidates,[{task:{title:'Review the plan'}}]).length,0);
});

test('only shows linked tasks and legacy meeting artifacts for this meeting, once',()=>{
  const source={kind:'record',id:'meeting'};
  const record={id:source.id,url:'room'};
  const workspace=[{type:'Folder',tasks:[{id:'direct',source},{id:'legacy'},{id:'unrelated'},
    {id:'trashed',source,trash:true},{id:'other',source:{kind:'record',id:'another'}}]},
    {type:'Folder',tasks:[{id:'hidden',source}],trash:true},
    ...['direct','legacy','other'].map(targetId=>({meetingId:record.id,scoutArtifact:{kind:'task',targetId}})),
    {meetingId:'another',scoutArtifact:{kind:'task',room:'room',targetId:'unrelated'}}];
  assert.deepEqual(Array.from(linkedTasks(record,workspace),r=>r.task.id),['direct','legacy']);
  assert.equal(linkedTasks({...record,provider:'google'},workspace).length,0);
});

test('spoken commitments, handoffs, retractions and conditional language',()=>{
  const people=['Maya','Alex','Sam'];
  const probes=[
    ['simple',1,'I’ll send the proposal on Friday.'],
    ['known person',1,'Alex will review the budget by Thursday.'],
    ['conditional',0,'I will send the file if finance confirms.'],
    ['negative',0,'I will not review the design.'],
    ['question',0,'Can you share the brief?'],
    ['withdrawal',0,'I’ll send the report.','Actually, I cannot send the report.'],
    ['hedge',0,'I will probably review that tomorrow.'],
    ['discussion',0,'We will need to talk more.'],
    ['decline',0,'I won’t be updating the timeline.'],
    ['two actions',2,'I will email the brief and I will call the vendor tomorrow.'],
    ['take ownership',1,'Let me take care of the invoice by Friday.'],
    ['spoken agreement',1,'Count on me to share the updated deck.'],
    ['assignment',1,'Maya is responsible for submitting the budget by Friday.'],
    ['first person',1,'I plan to send the invoice tomorrow.'],
    ['short action',1,'I’ll follow up.'],
    ['negated intention',0,'I’ll no longer lead the review.'],
    ['withdrawal in context',0,'I will send the report.','Actually, skip that. I no longer need to send the report.'],
    ['handoff',1,'I’ll send the budget Friday.','Actually, Alex will send the budget Friday instead.'],
    ['completed',0,'I will send the deck.','I already sent the deck.'],
    ['soft condition',0,'I’ll send the brief provided that the budget clears.']
  ];

  for(const [name,count,...lines] of probes){
    const result=suggestions({participants:people,transcriptLines:lines.map((t,i)=>line(t,'Maya',at+i*1000))});
    assert.equal(result.length,count,name);
    if(name==='handoff')assert.deepEqual([result[0].assignee,result[0].title],['Alex','Send the budget']);
    if(name==='assignment')assert.equal(result[0].title,'Submit the budget');
  }
  const split=extract('I will email the brief and I will call the vendor tomorrow.');
  assert.deepEqual(Array.from(split,t=>[t.title,t.due]),[['Email the brief',''],['Call the vendor','2027-01-05']]);
  const open=suggestions({transcriptLines:[line('I will send the brief.'),line('I will send the brief.','Alex')],
    chatLines:[line('I already sent the brief.','Maya',at+200)]});
  assert.deepEqual(Array.from(open,t=>t.assignee),['Alex']);
});

test('time, before, EOD, corrections and broad ranges retain their meaning',()=>{
  const examples=[
    ['Tuesday by 3 PM','2027-01-05','15:00',''],
    ['tomorrow at 2:30 PM','2027-01-05','14:30',''],
    ['before Friday','2027-01-07','',''],
    ['by EOD Friday','2027-01-08','','EOD'],
    ['by Friday. Actually, make that Monday','2027-01-11','',''],
    ['next week','','','next week']
  ];
  for(const [suffix,due,time,hint] of examples){
    const [task]=extract('I will send the report '+suffix+'.');
    assert.deepEqual([task.title,task.due,task.time,task.dueHint],['Send the report',due,time,hint]);
    assert.ok(task.quote.includes(suffix));
  }
});

test('a corrected date offers review without changing a saved task, duplicating it or reopening completed work',()=>{
  const pending=suggestions({transcriptLines:[line('I will send the budget by Tuesday.')],
    chatLines:[line('Actually, I’ll send the budget Friday instead.','Maya',at+50)]});
  const task={id:'existing',title:'My revised title',due:'2027-01-05',source:{suggestion:'maya|send the budget'}};
  const [candidate]=remaining(pending,[{task}]);
  assert.equal(candidate.reviewId,'existing');
  assert.equal(candidate.due,'2027-01-08');
  assert.equal(task.due,'2027-01-05');
  assert.equal(remaining(pending,[{task:{...task,status:'Done'}}]).length,0);
  assert.equal(remaining(pending,[{task:{...task,source:{...task.source,suggestedDue:'2027-01-08'}}}]).length,0);
});

test('decisions, questions and actions use the same final participant evidence as Tasks',()=>{
  const facts=(...entries)=>context.meetingSummaryFacts(entries.map((text,i)=>({...line(text,'Maya',at+i*500),id:'maya',scoutSession:'shared'})));
  assert.equal(facts('We may have approved the old design.','No one has confirmed that.').Decisions.length,0);
  assert.equal(facts('We approved the launch on Tuesday.','Actually that approval has been withdrawn.').Decisions.length,0);
  const revised=facts('We approved the budget.','We agreed to launch Friday.','Correction: the launch is on Monday.');
  assert.deepEqual(Array.from(revised.Decisions,v=>v.text),['We approved the budget.','Correction: the launch is on Monday.']);
  assert.equal(context.meetingFollowUps(facts('Has the budget been approved?','The budget has not been approved.')).length,0);
  assert.equal(context.meetingFollowUps(facts('Should we launch on Friday?','We agreed to launch on Thursday.')).length,0);
  assert.equal(facts('I will email Sam today.','I cannot email Sam today.')['Action items'].length,0);
});

test('the inline evidence budget covers early, middle and end across chat, notes and transcript',()=>{
  const Chat=Array.from({length:400},(_,i)=>'[2027-01-04T10:30:00Z] Maya: '+(i===201?'Accessibility checkpoint CEDAR-124':i===399?'Final support reference BLUEJAY-472':'Progress report '+i)).join('\n');
  const sources={Chat,Transcript:'[2027-01-04T10:30:01Z] Alex: Testing is done.',Notes:'Next check-in at 9 AM.'};
  for(const [query,answer] of [['Which accessibility checkpoint?','CEDAR-124'],['What is the final support reference?','BLUEJAY-472']]){
    const snippet=context.meetingQuestionContext(query,sources);
    assert.ok(snippet.length<=14000&&snippet.includes(answer));
    assert.match(snippet,/Maya: Progress report 0\b/);
    assert.match(snippet,/Alex: Testing is done/);
    assert.match(snippet,/Next check-in/);
  }
});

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
    {...line('I will email everyone.'),scoutSession:'agent'}]}).length,0);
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

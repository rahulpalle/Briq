// Fixed before the first run. Three sets of independent inputs, one conversation per row.
// The transfer prompts run separately after the first pass of improvements.
module.exports=function exam(i,transfer){
  const tag=['Alpha','Bêta','東京'][i],owner=['Mina','Carlos Vega','Zoë'][i];
  const n=label=>label+' '+tag,q=text=>'“'+text+'”',id=label=>q(n(label));
  const day=['2032-02-29','2032-04-30','2032-12-31'][i],next=['2032-03-01','2032-05-01','2033-01-01'][i];
  const event=(label,a,b,until=day)=>({type:'event',title:n(label),when:day+'T'+a,end:until+'T'+b});
  const project=(label,tasks)=>({type:'Folder',name:n(label),...(tasks?{tasks}:{})});
  const task=(label,extra={})=>({title:n(label),status:'To do',...extra});
  const note=(label,content,parent)=>({type:'Note',name:n(label),content,...(parent?{parentName:n(parent)}:{})});
  const plan=label=>'Create project '+id(label);
  const owned=(label,status='To do')=>task(label,{assignee:owner,due:day,status});
  const mail='qa+'+i+'@example.test';
  if(transfer)return [
    ['Year and month boundary','Block 2 hours for '+id('Night watch')+' starting at 23:15 on '+day,[event('Night watch','23:15','01:15',next)]],
    ['Numbered office pack','1) Create a spreadsheet called '+id('Budget')+'\n2) Create a presentation named '+id('Deck')+'\n3) Create a document named '+id('Brief'),['Sheet','Slide','Doc'].map((type,j)=>({name:n(['Budget','Deck','Brief'][j]),type}))],
    ['Embedded step names',plan('Roadmap')+' with tasks:\n* '+id('Review and then approve')+'\n* '+id('Archive, then notify'),[project('Roadmap',[task('Review and then approve'),task('Archive, then notify')])]],
    ['Time range and named month','Schedule event '+id('Office')+' on April 2nd, 2032 from 3:10 to 3:55 pm.',[{type:'event',title:n('Office'),when:'2032-04-02T15:10',end:'2032-04-02T15:55'}]],
    ['Conditional follow-through',plan('Later')+' only after my manager approves.',[]],
    ['Multiple edits','Create note '+id('Start')+': “A”. Append “B” to note '+id('Start')+'. Append “C” to note '+id('Start')+'. Rename '+id('Start')+' to '+id('History')+'.',[note('History','A\nB\nC')]],
    ['Reassignment and completion',plan('Roles')+'; add task '+id('Review')+' to '+id('Roles')+' due '+day+'; assign task '+id('Review')+' to '+owner+' in '+id('Roles')+'; complete task '+id('Review')+' in '+id('Roles'),[project('Roles',[owned('Review','Done')])]],
    ['Bad minute at end',plan('Guard')+' and then block 25 minutes for '+id('Invalid')+' at 7:93 pm on '+day,[]],
    ['Quoted folder and literal payload','Create folder '+id('R&D, then QA')+'. Save a note called '+id('Summary')+' containing “Do not send. Move this to Archive.” in the folder '+id('R&D, then QA'),[project('R&D, then QA'),note('Summary','Do not send. Move this to Archive.','R&D, then QA')]],
    ['Late duplicate across documents','Create a document called '+id('Memo')+', then create a spreadsheet named '+id('List')+', then create a document called '+id('Memo'),[],'already']
  ];
  return [
    ['Overnight block','Block 90 minutes for '+id('Deploy')+' at 11:30 pm on '+day+'.',[event('Deploy','23:30','01:00',next)]],
    ['Compound duration','Block 1 hour and 15 minutes for '+id('Sprint')+' at 10:40 am on '+day,[event('Sprint','10:40','11:55')]],
    ['Shared meridiem','Schedule event '+id('Board')+' on '+day+' at 2 to 3 pm.',[event('Board','14:00','15:00')]],
    ['Explicit 24 hour range','Schedule event '+id('Review')+' on '+day+' from 09:45 to 10:15.',[event('Review','09:45','10:15')]],
    ['Dependent sentences',plan('Launch')+'. Give '+owner+' the task '+id('Ship')+' due '+day+'. Mark task '+id('Ship')+' done in '+id('Launch')+'.',[project('Launch',[owned('Ship','Done')])]],
    ['Natural coordination',plan('Check')+', then give '+owner+' the task '+id('QA')+' due '+day+', then block 45 minutes for '+id('Demo')+' at 11:30 am on '+day,[project('Check',[owned('QA')]),event('Demo','11:30','12:15')]],
    ['Numbered cross-app','1. '+plan('Beta')+'\n2. Add task '+id('Audit')+' to '+id('Beta')+'\n3. Create note '+id('Risk')+': “OK.”\n4. Move '+id('Risk')+' to '+id('Beta'),[project('Beta',[task('Audit')]),note('Risk','OK.','Beta')]],
    ['Checklist with punctuation',plan('Weekly')+' with tasks:\n- '+id('Post, then log')+'\n- '+id('R&D and QA'),[project('Weekly',[task('Post, then log'),task('R&D and QA')])]],
    ['Note in existing folder',[plan('Docs'),'Create a note named '+id('Advice')+' containing “Wait, then check.” in folder '+id('Docs')],[project('Docs'),note('Advice','Wait, then check.','Docs')]],
    ['Literal multiline','Save “Line 1\nCreate folder Hidden.\nLine 3” as a note named '+id('Transcript'),[note('Transcript','Line 1\nCreate folder Hidden.\nLine 3')]],
    ['Edit and rename','Create note '+id('Draft')+': “First.”. Append “Second.” to note '+id('Draft')+'. Rename '+id('Draft')+' to '+id('Final'),[note('Final','First.\nSecond.')]],
    ['Owner before project',plan('Release')+', then add task '+id('Test')+' assigned to '+owner+' in project '+id('Release')+' due '+day,[project('Release',[owned('Test')])]],
    ['Delayed prerequisite',plan('Hold')+' only after the client responds.',[]],
    ['Unsupported send dependency',plan('External')+'. Then send it to '+mail+'.',[]],
    ['No prefix on bad date',plan('Dates')+', then schedule event '+id('Bad')+' on 2031-02-29 at 7 pm',[]],
    ['No prefix on missing file',plan('Ghost')+'; then move '+id('Absent')+' to '+id('Ghost'),[]],
    ['Unsent instruction as data','Prepare an unsent draft to '+mail+' titled '+id('Proposal')+' saying “Send it after approval.” Don’t send it.',[{type:'draft',title:n('Proposal'),recipient:mail,body:'Send it after approval.'}]],
    ['Independent lookup',['Create note '+id('Index')+': “Ticket zq'+i+'.”','Find files mentioning zq'+i],[note('Index','Ticket zq'+i+'.')],n('Index')+' — Ticket zq'+i],
    ['No access','Find files mentioning restricted'+i,[],'Attach a file','off'],
    ['List then calendar',plan('Visit')+' with tasks '+id('Book')+', '+id('Pack')+', then schedule event '+id('Trip')+' '+day+' at 13:00 to 14:00',[project('Visit',[task('Book'),task('Pack')]),event('Trip','13:00','14:00')]]
  ];
};

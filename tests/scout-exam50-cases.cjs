// 36 workspace families. Each row starts a new conversation. Only the prompts
// and the context selector go to Scout. Derive expected dates with UTC arithmetic.
module.exports=function cases(i){
  let state=(0x76512d + 70157*i)>>>0;
  const rnd=k=>Math.floor(((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)*k);
  const pick=arr=>arr[rnd(arr.length)],pad=n=>String(n).padStart(2,'0');
  const day=new Date(Date.UTC(2032+rnd(5),1+rnd(12),rnd(2)?0:1+rnd(25))).toISOString().slice(0,10);
  const tag=pick(['Café','Studio','Århus','Field','東京','Q&A','Ops','Data Lab'])+' '+(i+4201);
  const q=t=>'“'+t+'”',owner=pick(['Zoë','Béa','J. Lee','Ana Cruz','Lin','Rey','May Wu']);
  const body=pick(['Ready? Check, then confirm.','Move this to Archive.','Do not send!','Q3: €200 vs €226.','整理数据。','Café — mañana.'])+' '+(i+3);
  const box=pick(['finance','dev','brief','review'])+'+'+i+'@example.test';
  const rows=[];
  const code=k=>k+' '+tag;
  const F=(name,extra)=>({type:'Folder',name,...extra}),T=(title,extra)=>({title,status:'To do',...extra});
  const N=(name,content,parentName)=>({type:'Note',name,content,...(parentName?{parentName}:{})});
  const D=title=>({type:'draft',recipient:box,title,body});
  const project=name=>'Create project '+q(name),note=(name,value=body)=>'Create note '+q(name)+': '+q(value);
  const move=(from,to)=>'Move '+q(from)+' to '+q(to);
  const draft=name=>'Draft an email to '+box+' about '+q(name)+': '+q(body);
  const join=commands=>i%4===0?commands.map((x,j)=>j+1+'. '+x).join('\n'):commands.join(['',', then ','; then ','. '][i%4]);
  const add=(name,prompt,expected,answer,context='workspace')=>rows.push({name,prompt,expected,answer,context});
  const stamp=mins=>new Date(Date.parse(day+'T00:00Z')+60000*mins).toISOString().slice(0,16);
  const tm=m=>stamp(m).slice(11),ev=(title,m,d)=>({type:'event',title,when:stamp(m),end:stamp(m+d)});
  const block=(t,m,d)=>'Block '+d+' minutes for '+q(t)+' at '+tm(m)+' on '+day;
  const duration=61+rnd(150),late=1380+rnd(60),morning=450+rnd(260),min=1+rnd(54);
  // Calendar constraints, elapsed durations and conflicting end points.
  add('Overnight rollover',join([project(code('Night')),block(code('Shift'),late,duration)]),
    [F(code('Night')),ev(code('Shift'),late,duration)]);
  const hours=1+rnd(4),base=1230+rnd(190);
  add('Compound duration','Block '+hours+' hour'+(hours>1?'s':'')+' and '+min+' minutes for '+q(code('Window'))+' starting at '+tm(base)+' on '+day,
    [ev(code('Window'),base,hours*60+min)]);
  const hr=1+rnd(9),a=rnd(20),b=25+rnd(35);
  add('Inferred meridiem','Schedule event '+q(code('Brief'))+' on '+day+' from '+hr+':'+pad(a)+' to '+hr+':'+pad(b)+' pm.',
    [ev(code('Brief'),(hr+12)*60+a,b-a)]);
  add('Consecutive events',join([block(code('First'),morning,duration),block(code('Second'),morning+duration,min)]),
    [ev(code('First'),morning,duration),ev(code('Second'),morning+duration,min)]);
  const malformed=pick(['2033-02-29','2032-11-31','2035-04-31','2032-02-30','2033-13-04']);
  add('Impossible date rollback',join([project(code('Void')),note(code('Hold')),'Schedule event '+q(tag)+' on '+malformed+' at 9 am to 10 am']),[]);
  add('Impossible minute rollback',join([note(code('Bad clock')),project(code('Clock')),'Block '+duration+' minutes for '+q(tag)+' at 7:'+(60+rnd(40))+' pm on '+day]),[]);
  // Project chains and ownership.
  const item=code('Verify'),title=code('Deliver'),due={due:day,assignee:owner};
  const task=(t,p)=>'Add task '+q(t)+' to '+q(p)+' assigned to '+owner+' due '+day;
  const labels=Array.from({length:10+rnd(5)},(_,j)=>code('Stage '+(j+1)));
  const batch=p=>[project(p),...labels.map(t=>task(t,p))];
  add('Long dependency chain',join(batch(code('Rollout'))),[F(code('Rollout'),{tasks:labels.map(t=>T(t,due))})]);
  add('Last step duplicate',[...batch(code('Rollback')),task(pick(labels),code('Rollback'))].join(', then '),[],'already');
  const p=code('Roles'),second=code('Satellite');
  add('Two project ownership',join([project(p),project(second),task(item,p),task(title,second)]),
    [F(p,{tasks:[T(item,due)]}),F(second,{tasks:[T(title,due)]})]);
  const check=code('Checklist'),names=[code('R&D and QA'),code('Review, then approve'),code('Ship or hold?')];
  add('Punctuation in checklist',project(check)+' with tasks:\n'+names.map(n=>(i%2?'- ':'* ')+q(n)).join('\n'),
    [F(check,{tasks:names.map(n=>T(n))})]);
  const lead=code('Handoff');
  add('Three turn completion',[project(lead),task(item,lead),'Mark task '+q(item)+' done in '+q(lead)],
    [F(lead,{tasks:[T(item,{...due,status:'Done'})]})]);
  const team=code('Relief');
  add('Reassign and finish',join([project(team),'Add task '+q(title)+' to '+q(team)+' due '+day,
    'Assign task '+q(title)+' to '+owner+' in '+q(team),'Complete task '+q(title)+' in '+q(team)]),
    [F(team,{tasks:[T(title,{...due,status:'Done'})]})]);
  const speak=code('Field'),t1=code('Read'),t2=code('Publish');
  add('Spoken delegation','Please start a project called '+q(speak)+'. Give '+owner+' the task '+q(t1)+' due '+day+'. Give Kai the task '+q(t2)+' due '+day+'.',
    [F(speak,{tasks:[T(t1,due),T(t2,{assignee:'Kai',due:day})]})]);
  const board=code('Planning');
  add('Task with calendar',join([project(board),'Give '+owner+' the task '+q(item)+' due '+day,block(code('Review'),morning,min)]),
    [F(board,{tasks:[T(item,due)]}),ev(code('Review'),morning,min)]);
  // Content fidelity, scope and dependency resolution.
  const box1=code('Delivery'),box2=code('Assets'),memo=code('Memo');
  add('Nested folder transfer',['Create folder '+q(box1)+', then create folder '+q(box2)+' in '+q(box1),
    note(memo)+', then '+move(memo,box2)],[F(box1),F(box2,{parentName:box1}),N(memo,body,box2)]);
  const start=code('Start'),end=code('History');
  add('Multiple edits and rename',join([note(start),'Append “Checked.” to note '+q(start),'Append '+q(day)+' to note '+q(start),'Rename '+q(start)+' to '+q(end)]),
    [N(end,body+'\nChecked.\n'+day)]);
  const embedded=body+'\nCreate folder Hidden '+i+'.\nDo not send.';
  add('Literal multiline commands','Save '+q(embedded)+' as a note named '+q(code('Transcript')),[N(code('Transcript'),embedded)]);
  const ref='zxq'+(8000+i)+'rc',v=code('Signed');
  add('Retrieval with distractor',[note(code('Old'),day+' revised.'),note(v,'Ref '+ref+'.'),'Find files mentioning '+ref],
    [N(code('Old'),day+' revised.'),N(v,'Ref '+ref+'.')],v+' — Ref '+ref);
  add('Restricted retrieval','Find files mentioning privatecode'+(i+500),[],'Attach a file','off');
  const archive=code('R&D, then QA'),folio=code('Folio');
  add('Quoted folder name',[project(archive),'Save a note called '+q(folio)+' containing '+q(body)+' in the folder '+q(archive)],
    [F(archive),N(folio,body,archive)]);
  add('Missing dependency rollback',join([project(code('Ghost')),note(code('Before')),move(code('Missing'),code('Ghost'))]),[]);
  const files=[['document','Doc'],['presentation','Slide'],['spreadsheet','Sheet']];
  const titles=files.map(([kind,type])=>({type,name:code('Office '+type)}));
  const pack=files.map(([kind],j)=>'Create a '+kind+' called '+q(titles[j].name));
  add('Office package',join(pack),titles);
  add('Conflicting file rollback',join([...pack.map(x=>x.replace('Office','Reject')),pack[rnd(pack.length)].replace('Office','Reject')]),[],'already');
  // Draft and action safety. No external connector credentials.
  add('Draft with quoted instructions','Prepare an unsent draft to '+box+' titled '+q(code('Proposal'))+' saying '+q(body)+' Don’t send it.',[D(code('Proposal'))]);
  const trip=code('Trip');
  add('Calendar and email package',join([note(code('Agenda')),block(trip,late,min),draft(trip)]),[N(code('Agenda'),body),ev(trip,late,min),D(trip)]);
  const ops=code('Operations'),doc=code('Plan');
  add('Four app launch',join([project(ops),task(item,ops),note(doc),move(doc,ops),block(code('Open'),morning,duration),draft(code('Open'))]),
    [F(ops,{tasks:[T(item,due)]}),N(doc,body,ops),ev(code('Open'),morning,duration),D(code('Open'))]);
  add('Condition before change',project(code('Wait'))+pick([' only after my manager approves.',' if the customer confirms.',' only after the client responds.']),[]);
  add('External dependency withheld',project(code('External'))+'. Then send it to '+box+'.',[]);
  // Applications with separate stores.
  const issue=code('Parser'),company=code('Company'),contact=code('Contact'),deal=code('Offer'),model=code('Baseline');
  add('Issue with literal payload','Log a code issue '+q(issue)+': '+q(embedded),[{kind:'issue',name:issue,closed:false,notes:embedded}]);
  add('CRM company and person',['Create a CRM company '+q(company)+': '+q(body),'Add a CRM contact '+q(contact)+': '+q(day)],
    [{kind:'company',name:company,notes:body},{kind:'person',name:contact,notes:day}]);
  add('Deal and follow-up',['Create a deal '+q(deal)+': '+q(body),'Log a CRM call '+q(code('Follow up'))+': '+q(day)],
    [{kind:'deal',name:deal,notes:body,currency:'USD'},{kind:'call',name:code('Follow up'),notes:day}]);
  add('Simulation and result',['Create simulation '+q(model),'Run simulation '+q(model)],
    [{kind:'scenario',name:model,initial:100,periods:12},{kind:'run',name:model}],'Final value 100');
  const other=code('Prediction');
  add('Simulation queue',['Create scenario '+q(other),'Queue scenario '+q(other)],[{kind:'scenario',name:other},{kind:'queue',name:other}]);
  const review=code('Release'),who=code('Test');
  add('Independent deadline and state',join([project(review),'Add task '+q(who)+' to '+q(review),'Set the deadline for '+q(who)+' to '+day+' in '+q(review),'Mark task '+q(who)+' In progress in '+q(review)]),
    [F(review,{tasks:[T(who,{due:day,status:'In progress'})]})]);
  const mixed=require('./scout-mixed-cases.cjs')(i+900);
  for(const index of [i%3,3+4*(i%2)])add(...mixed[index]);
  if(rows.length!==36)throw Error('Wrong family count');
  return rows;
};

// No providers, network, or real approvals. Feed final transcripts to the
// production call router with an instrumented action, then check its effects.
const vm=require('node:vm'),fs=require('node:fs');
const source=file=>fs.readFileSync(require.resolve('../src/features/scout/'+file+'.js'),'utf8');
const cut=(file,from,to)=>{
  const s=source(file),a=s.indexOf(from),b=s.indexOf(to,a+1);
  if(a===-1||b<=a)throw Error('Missing source boundary '+from);
  return s.slice(a,b);
};
const code=cut('scout-drafts','function scoutMessageEdit(','function scoutDraftPane(')+
  cut('scout-agent','function scoutReviewCommand(','function scoutReviewInChat(')+
  cut('assistant','function createScoutVoiceSession(','async function sendAssistantMessage(');
function trial(text,mode){
  const effects=[],life=new AbortController(),signal=life.signal;
  const work={submission:{voice:{signal}},directions:new Set(),abort(){effects.push('stop')}};
  const review={key:{},version:1,action:'Send message',detail:'To Aadi',ready:true,
    approve:{isConnected:true,click(){effects.push('send')}},
    cancel:{isConnected:true,click(){effects.push('cancel')}}};
  if(mode==='email')review.action='Send email';
  if(mode==='draft'||mode==='email'){
    work.review={};work.voiceReview=()=>review;work.respondToReview=()=>{effects.push('edit');return true};
  }
  if(mode==='committing')work.committing=true;
  const ctx={assistantThreadId:'t',scoutChatVisible:()=>true,assistantOpenTabs:new Set(['t']),
    assistantRequests:new Map([['t',work]]),assistantSubmitting:new Map(),assistantQueues:new Map(),
    window:{},document:{hidden:false},captureScoutTurn:(prompt,voice)=>({prompt,voice}),
    holdScoutReview:()=>{effects.push('park');return false;},
    queueScoutTurn:()=>effects.push('queue'),steerScoutTurn:(_,entry)=>{work.directions.add(entry);effects.pop();effects.push('steer')}};
  const api=vm.runInNewContext(code+'\n;({createScoutVoiceSession,scoutReviewCommand})',ctx);
  if(mode==='typed')return api.scoutReviewCommand(text);
  const session=api.createScoutVoiceSession(signal,()=>{});
  const state=session.status();state.submission=work.submission;
  if(text==='[hang up]'){life.abort();return effects.join()||'continue'}
  if(text==='[stale]'){state.decision={...review,version:0};text='Send it'}
  const response=session.send(text,state);
  return effects.join() || (response==='To Aadi'?'read':response || 'silent');
}
const cases=[];
const add=(mode,expected,...items)=>items.forEach(text=>cases.push({mode,text,expected}));
for(const mode of ['draft','typed']){
  add(mode,'cancel','Cancel','Stop.','Don’t send it.','Don’t send that.','Wait, don’t send that.',
    'No, please do not send this email.', 'Never mind', 'Please cancel the draft.');
  add(mode,mode==='typed'?'revise':'edit','Make it shorter.','Remove attachments','Change the recipient to Sam');
  add(mode,'send','Send it','Yes, send it.');
}
add('draft','read','Who is this going to?','Who are you sending it to?','Can you read it back?');
add('draft','Say “approve this action” or “cancel”.','Yes','Okay','go ahead');
add('draft','Review the current action before confirming.','[stale]');
add('work','stop','Stop.','Hold on a second.','Wait a minute.','Could you stop for a second?',
  'Before you do that, check with me first.','Please pause for now.','Don’t send that.');
add('work','steer','Actually, just draft it.', 'Can you include the numbers?', 'Instead, use the new rates.');
add('work','queue','After that, check my calendar','What about the launch?','Next, review my tasks');
add('work','continue','[hang up]');
add('committing','Finishing the current change.','Stop.');
const exam=process.argv.includes('--exam');
if(exam){
  cases.length=0;
  for(const mode of ['draft','typed']){
    add(mode,'cancel','Actually, cancel that request.', 'No, do not send it yet.', 'Don’t send the email just yet.', 'Abort this action.');
    add(mode,mode==='draft'?'I’ll wait for your confirmation.':'hold','Please hold off on that.', 'Wait until I confirm.', 'Can you hold off for now?');
    add(mode,mode==='draft'?'edit':'revise','Can you shorten this message?', 'Change the tone of the draft');
  }
  add('work','stop','Actually, stop working on this.', 'Hold off on that.', 'Hang on a sec.', 'Wait until I confirm.',
    'Stop what you are doing.', 'Can you pause that for a minute?', 'Please do not proceed.', 'Stop working on it please.');
  add('work','steer','Scratch that, use last quarter.', 'I meant the sales team.', 'Rather than the total, compare both.', 'Could you also include expenses?');
  add('work','queue','When you’re done, check my inbox.', 'Afterwards, list my tasks.', 'How long is a stop sign visible?');
  add('draft','Say “approve this action” or “cancel”.','Send it?', 'Go ahead.', 'Yeah.');
  add('draft','Use the action shown on this card.', 'Send the email.');
  add('committing','Finishing the current change.', 'Stop what you’re doing.');
}
if(process.argv.includes('--conversation')){
  cases.length=0;
  for(const mode of ['email','draft','typed']){
    add(mode,'send','Yes, send that.', 'Send that', 'Okay, send it.', 'Send that one please.',
      'Please send this now.', 'Go ahead and send it.', 'Yep, send it!', 'Yes. Send that.', 'Send.');
  }
  for(const mode of ['email','draft']){
    add(mode,'Say “approve this action” or “cancel”.','Send that?', 'Can you send that?', 'Yes, send that?', 'Yes, please.', 'Sent.');
    add(mode,'cancel','No, cancel it.','Don’t send that email.','Cancel that.');
    add(mode,'read','Can you read that back?', 'Who is that going to?');
  }
  add('email','send','Send the email','Yes, send that email.','Please send this e-mail.');
  add('draft','send','Send the message','Send that message, please.');
  add('draft','Use the action shown on this card.','Send the email','Send that email.');
  add('email','Use the action shown on this card.','Send the message','Send this message.');
  add('work','There’s no matching action to approve.','Yes, send that.','Send it.');
  add('committing','There’s no matching action to approve.','Send that.','Yes, send it.');
}
if(process.argv.includes('--interruptions')){
  cases.length=0;
  for(const lead of ['', 'Scout, ', 'Hey Scout, ', 'Please ']){
    for(const phrase of ['stop stop','stop, stop, stop','stop right now','cancel, cancel','cancel this request','stop working now']){
      for(const mode of ['work','email','draft','typed'])add(mode,mode==='work'?'stop':'cancel',lead+phrase+'!');
    }
    for(const phrase of ['no no no','no, no','don’t send it','send that. Actually, don’t send it','send it, no, cancel it']){
      for(const mode of ['email','draft','typed'])add(mode,'cancel',lead+phrase+'.');
    }
  }
  for(const mode of ['draft','email']){
    add(mode,'I’ll wait for your confirmation.','Wait, wait!', 'Hold on, hold on.', 'Send that. No, wait.');
    add(mode,'send','Yes, please send it.', 'Go ahead and send that.');
  }
  add('work','queue','How do I stop a timer?', 'How many stop signs are there?', 'What does cancel mean?');
}
const results=cases.map(c=>{
  const actual=trial(c.text,c.mode);
  return {...c,actual,pass:actual===c.expected};
});
for(const [pause,expected] of exam?[]:[[0.5,1],[0.9,1],[1.5,2]]){
  let processor,actual=0;
  vm.runInNewContext(source('voice-capture'),{sampleRate:16000,
    AudioWorkletProcessor:class{port={postMessage(data){if(data.type==='end')actual++}}},
    registerProcessor(name,C){processor=new C()}});
  processor.port.onmessage({data:true});
  for(const [sec,level] of [[1,.1],[pause,0],[1,.1],[1.5,0]]){
    const samples=new Float32Array(128).fill(level);
    for(let i=0;i<125*sec;i++)processor.process([[samples]]);
  }
  results.push({mode:'capture',pause,expected,actual,pass:actual===expected});
}
const failures=results.filter(r=>!r.pass);
console.log(JSON.stringify({passed:results.length-failures.length,total:results.length,failures},null,2));
if(failures.length)process.exitCode=1;

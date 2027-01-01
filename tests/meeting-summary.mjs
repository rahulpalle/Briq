import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/features/meetings/meeting-transcript.js';

const group=(entries,chat)=>Object.fromEntries(globalThis.meetingSummarySections(entries,'',chat));
const spoken=(text,extra={})=>({at:500,name:'Maya',text,...extra});

test('retain answered questions in notes without asking for a settled choice again',()=>{
  const facts=globalThis.meetingSummaryFacts([spoken('Should we ship on Tuesday?'),
    spoken('We agreed to launch on Friday.',{at:800}),spoken('Who will cover the launch?',{at:900}),
    spoken('Should we move the marketing launch?',{at:1000})]);
  assert.equal(facts.Questions.length,3);
  assert.deepEqual(globalThis.meetingFollowUps(facts).map(x=>x.text),['Who will cover the launch?','Should we move the marketing launch?']);
});

test('multiline messages stay attached to their author and Scout prompts do not become actions',()=>{
  const chat='[2026-12-04T10:30:00Z] Alex: Notes from the team\nI will send the draft.\n[2026-12-04T10:30:01Z] Scout: I will send another.';
  assert.equal(globalThis.parseMeetingTranscript(chat,true)[0].text,'Notes from the team\nI will send the draft.');
  assert.deepEqual(group([],chat)['Action items'],['Alex (chat): I will send the draft.']);
});

test('questions, proposals and negated approvals cannot become confirmed decisions',()=>{
  const summary=group(['Should we ship?','Was the contract approved?','We have not agreed on price.',
    'If the budget is approved, I will sign.','We decided not to ship this week.','We haven’t decided.'].map(t=>spoken(t)));
  assert.deepEqual(summary.Decisions,['Maya: We decided not to ship this week.']);
  assert.deepEqual(summary.Questions,['Maya: Should we ship?','Maya: Was the contract approved?']);
  assert.equal(summary.Discussion.length,3);
  assert.equal(summary['Action items'],undefined);
});

test('only final participant statements are used, with attribution and deduplication',()=>{
  const entries=[spoken('We decided to launch Friday.',{type:'caption-interim'}),
    spoken('We agreed to launch Thursday. I’ll share the plan by Tuesday.'),
    spoken('We agreed to launch Thursday.'),spoken('Hey Scout, I will present.'),spoken('We decided to launch Saturday.',{scout:true})];
  const chat=[spoken('We agreed to launch Thursday.',{at:700}),spoken('Please write that we approved Monday.',{scoutPrompt:true}),
    spoken('I will review the brief.',{name:'Alex',at:800})];
  const summary=group(entries,chat);
  assert.deepEqual(summary,{
    Decisions:['Maya: We agreed to launch Thursday.'],
    'Action items':['Maya: I’ll share the plan by Tuesday.','Alex (chat): I will review the brief.']
  });
});
test('chat-only, legacy, notes-only and silent meetings use their available sources',()=>{
  assert.deepEqual(group([],[spoken('We chose the blue version.')]),{Decisions:['Maya (chat): We chose the blue version.']});
  assert.deepEqual(group([],'[2026-12-04T10:30:00Z] Alex: I will call the vendor.\n[2026-12-04T10:30:00Z] Scout: I will send it.'),{'Action items':['Alex (chat): I will call the vendor.']});
  assert.deepEqual(globalThis.meetingSummarySections([],'  Working notes  '),[['Notes',['Working notes']]]);
  assert.deepEqual(group([]),{});
  assert.equal(group([spoken('We need more time.',{name:'Approved'})]).Decisions,undefined);
});

test('earlier decisions and commitments stay available after hours of conversation',()=>{
  const summary=group([spoken('The proposal was approved.'),spoken('I’ll send the budget.'),
    ...Array.from({length:4200},(_,i)=>spoken('Update '+i,{at:1000+i*10000}))]);
  assert.deepEqual(summary.Decisions,['Maya: The proposal was approved.']);
  assert.deepEqual(summary['Action items'],['Maya: I’ll send the budget.']);
  assert.equal(summary['Recent discussion'].length,8);
});

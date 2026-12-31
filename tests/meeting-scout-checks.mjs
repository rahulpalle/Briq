import assert from 'node:assert/strict';
import test from 'node:test';
import {answerMeetingQuestion} from '../server/meetings/meeting-ask.mjs';
import scoutUtilities from '../src/features/scout/scout-utilities.js';

test('meeting questions share the same pure answers as Scout without a provider', async () => {
  for (const [question,expected] of [
    ['What is seventeen times nineteen?', '323'],
    ['What is 18% of 2400?', '432'],
    ['What is 143 plus 12?', '155']
  ]) {
    assert.equal(scoutUtilities.answerTurn(question),expected);
    assert.equal(await answerMeetingQuestion({question}),expected);
  }
  const history=[{role:'user',content:'What is 16 times 7?'},{role:'assistant',content:'112'}];
  assert.equal(await answerMeetingQuestion({question:'Add 4 to that',history}),'116');
  await assert.rejects(answerMeetingQuestion({question:'What is 16 times 7?',history:[{}]}),{status:400});
  await assert.rejects(answerMeetingQuestion({question:'a'.repeat(501)}),{status:400});
  await assert.rejects(answerMeetingQuestion({question:'What was decided?',apiKey:'fixture'}),{status:409});
});

const options={question:'What is our budget?',apiKey:'fixture',notes:'Two items cost 12 and 4.'};
const completion=(content,finish_reason='stop')=>Response.json({choices:[{message:{content},finish_reason}]});
test('check drafts against shared Scout rules with one corrective attempt',async()=>{
  for(const draft of [completion('12 + 4 = 18'),completion(''),completion('12 +','length'),completion('```json\n{broken}\n```')]){
    const calls=[];
    const answer=await answerMeetingQuestion({...options,fetchImpl:async(_,init)=>{
      calls.push(init);
      return calls.length===1?draft:completion('12 + 4 = 16');
    }});
    assert.equal(calls.length,2);
    assert.equal(calls[0].signal,calls[1].signal);
    const {messages}=JSON.parse(calls[1].body);
    assert.match(messages[0].content,/Reconcile figures/);
    assert.ok(!messages[0].content.includes(options.notes));
    assert.match(messages[1].content,/Two items/);
    assert.match(messages.at(-2).content,/Recheck/);
    assert.equal(answer,'12 + 4 = 16');
  }
});
test('never return a twice-invalid draft or retry a rate limit',async()=>{
  let count=0;
  await assert.rejects(answerMeetingQuestion({...options,fetchImpl:async()=>{
    count++;return completion('12 + 4 = 18');
  }}),{status:502});
  assert.equal(count,2);
  await assert.rejects(answerMeetingQuestion({...options,fetchImpl:async()=>{
    count++;return Response.json({},{status:429});
  }}),{status:429});
  assert.equal(count,3);
});

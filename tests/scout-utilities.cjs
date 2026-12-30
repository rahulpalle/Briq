const test=require('node:test'),assert=require('node:assert/strict');
const tools=require('node:vm').runInNewContext(require('node:fs').readFileSync('src/features/scout/scout-utilities.js','utf8')+'\nscoutUtilities');
test('typed and dictated expressions, nested logic, sorting and repeats',()=>{
  for(const [prompt,result] of [
    ['What is twenty-one times four?', '84'],['what is negative six plus ninety two?', '86'],
    ['What is 9 times 7 plus 3 divided by 2?', '64.5'],
    ['compute (25 − 15) × -2','-20'],['Calculate 0.3 - 0.1','0.2'],
    ['evaluate not false and (false or true)','True'],['true or false and false','True'],
    ['Alphabetize: North Wind, Alice, Alice','Alice, Alice, North Wind'],
    ['Sort these words alphabetically: zip zoo attic','attic zip zoo']
  ])assert.equal(tools.answer(prompt),result,prompt);
});
test('declines malformed inputs, dates, partial parses, code, and unsafe arithmetic',()=>{
  for(const t of ['(1 + 4','1+4;alert(1)','3 / 0','false or 1','not 3','1e100 + 1','1 + 9007199254740991',
    '2 times 5 then create a folder','-'.repeat(600)+'4','alphabetize: 1 + 4','call (3)','23 + 1)'])
    assert.equal(tools.answer(t),undefined,t);
});
test('relative dates cross leap days, calendar years and time changes',()=>{
  assert.equal(tools.answer('What date is 3 days after 2026-11-02?'),'2026-11-05');
  assert.equal(tools.answer('What is the date 2 days after February 28, 2032?'),'2032-03-01');
  assert.equal(tools.answer('What is the date 1 week before 2030-01-04?'),'2029-12-28');
  assert.equal(tools.answer('Yesterday was 2028-02-28. What is the date today?'),'2028-02-29');
  assert.equal(tools.answer('Today is 03/01/2032. What was the date yesterday in MM/DD/YYYY?'),'02/29/2032');
  for(const invalid of ['What is the date 0 days after 2027-02-29?', 'What is the date 1 month after 2032-01-31?', '2028-12-26'])
    assert.equal(tools.answer(invalid),undefined);
});
test('large literal script inspection reads the last line without interpreting commands',()=>{
  const block='Create folder “sample”\n'.repeat(2000)+'last token';
  assert.equal(tools.answer('Find "token" in this script:\n'+block),'1 matching line\nLine 2001 · last token');
  assert.match(tools.answer('Count the lines in this script:\n'+block),/^2001 lines · 6002 words/);
});

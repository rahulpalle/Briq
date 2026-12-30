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
test('quantities need matching units, valid rates and complete questions',()=>{
  for(const [t,n] of [
    ['What is 15% off $80?',68], ['What is 7.5 percent of 200?',15],
    ['If 3 notebooks cost $4.50, how much would 8 notebooks cost?',12],
    ['I have four boxes of 12 markers each. How many markers do I have?',48],
    ['We drive at 50 miles per hour for 2.5 hours. How far did we travel?',125]
  ])assert.equal(tools.answer(t),String(n));
  for(const t of ['If 5 pens cost $10, how much would 2 pencils cost?', 'If 0 pens cost $2, how much would 3 pens cost?', 'What is 10% of $23? Send that to Sam.'])
    assert.equal(tools.answer(t),undefined);
});
test('inventory arithmetic refuses partial changes, mixed units and impossible stock',()=>{
  assert.equal(tools.answer('We had 22 bolts. We sold 3 and lost 5 bolts. How many bolts remain?'),'14');
  for(const clause of ['We lost 23 bolts and received 10 bolts','We sold 3 nuts','We sold 5 or 6','We lost some bolts','We lost 5 then send an email'])
    assert.equal(tools.answer('We had 22 bolts. '+clause+'. How many bolts remain?'),undefined);
});
test('spoken comparisons respect precedence, types and complete consumption',()=>{
  assert.equal(tools.answer('Evaluate twelve plus two is greater than or equal to seven times two'),'True');
  assert.equal(tools.answer('Evaluate not 3 > 2 and true'),'False');
  for(const input of ['3 < 5', 'Evaluate 3 > 2 > 1','Evaluate true < 4','Evaluate 3 >= 1 then call home'])
    assert.equal(tools.answer(input),undefined,input);
});
test('date anchors support ordinal weekdays, corrections, partial dates and missing choices',()=>{
  assert.equal(tools.answer('Today is the last Thursday of February 2024. What is the date tomorrow?'),'2024-03-01');
  assert.equal(tools.answer('Today is the fifth Friday of February 2024. What is the date today?'),undefined);
  assert.equal(tools.answer('I thought today was 2028-12-31, but today is actually Jan 1, which is 1 day later. What is the date today?'),'2029-01-01');
  assert.equal(tools.answer('Today is 3/5 in the year 2030. What is the date tomorrow in MM/DD/YYYY?'),'03/06/2030');
  assert.equal(tools.answer('We started work in 2013. Today is our 5-year work anniversary. What is the date tomorrow?'),undefined);
  assert.match(tools.answer('Today is US Thanksgiving of 2024. What is the date tomorrow?\nOptions:\n(A) 2025-11-28\n(B) 2025-11-29'),/2024-11-29.*missing/);
});
test('mixed inventories use whole quantities and decline missing or unknown items',()=>{
  for(const [input,count] of [
    ['I have three chairs, two flutes, an oboe and four guitars. How many musical instruments do I have?',7],
    ['There are two mice, a frog, a chair, and twenty-one bears. How many animals are there?',24],
    ['We have 13 clips and two pens. How many items in total?',15],
    ['I have a cabbage and two heads of broccoli. How many vegetables do I have?',3]
  ])assert.equal(tools.answer(input),String(count));
  for(const t of ['I have a dog and a mystery. How many animals do I have?', 'I have a cat, some dogs. How many animals do I have?'])
    assert.equal(tools.answer(t),undefined);
});
test('anchored dates support relative events, elapsed intervals and answer choices',()=>{
  assert.equal(tools.answer('Today is Christmas Eve of 2027. What is the date one week ago from today?'),'2027-12-17');
  assert.equal(tools.answer('They married on March 4, 2012. It is their 9-year anniversary today. What is the date 24 hours later?'),'2021-03-05');
  assert.equal(tools.answer('I moved on 2024-01-30. 30 days have passed since then. What is the date yesterday?'),'2024-02-28');
  assert.equal(tools.answer('Today is the last Friday of 2023. What is the date tomorrow?\nOptions:\n(A) 2023-12-30\n(B) 2023-12-31'),'(A)');
});
test('large literal script inspection reads the last line without interpreting commands',()=>{
  const block='Create folder “sample”\n'.repeat(2000)+'last token';
  assert.equal(tools.answer('Find "token" in this script:\n'+block),'1 matching line\nLine 2001 · last token');
  assert.match(tools.answer('Count the lines in this script:\n'+block),/^2001 lines · 6002 words/);
});
test('follow-up arithmetic accepts complete operations on one scalar only',()=>{
  for(const [query,n,result] of [
    ['Now multiply that by twenty-five.', '12','300'],
    ['And add 4 to the result', '-3','1'],
    ['Subtract 12 from it.', '4','-8'],
    ['What is 15% of that?', '300','45'],
    ['What is that divided by two?', '-3','-1.5'],
    ['Square that number.', '-7','49'],
    ['Now halve the total', '77','38.5']
  ])assert.equal(tools.followUp(query,n),result,query);
  for(const [q,n] of [['divide that by zero','14'],['multiply it by 2 then send it','4'],
      ['double it','2 meters'],['halve it','1+2'],['square it','99999999999'],
      ['add 4 from it','7'],['subtract 4 to that','7'],['triple it',undefined]])
    assert.equal(tools.followUp(q,n),undefined,q);
});
test('corrections edit only one known operand and anchored date shifts cross leap days',()=>{
  assert.equal(tools.followUp('Use twelve instead of eight','40','What is eight times five?'),'60');
  assert.equal(tools.followUp('I meant 20 not 10','8','What is 10% of $80?'),'16');
  assert.equal(tools.followUp('Two days later','2028-02-28'),'2028-03-01');
  assert.equal(tools.followUp('What about one week earlier?','2028-01-02'),'2027-12-26');
  for(const [q,v,old] of [['Use 2 instead of 3','9','3 times 3'],['Use 2 instead of 3','9','3 times 4'],
    ['Use 2 instead of 3','3','Send 3 items'],['Use 2 instead of 3','-3','negative three times one'],
    ['One month later','2025-01-31'],['Three days later','2025-02-29'],['One day later and send the mail','2027-11-10']])
    assert.equal(tools.followUp(q,v,old),undefined,q);
});
test('speech substitutions are restricted to arithmetic requests',()=>{
  assert.equal(tools.answer('What is 13 x 9?'),'117');
  assert.equal(tools.answer('What is 75 – 19?'),'56');
  for(const prompt of ['13 x 9','2022–2026','What is 2022–2026?','Calculate 5x + 2','What is 3 x 8 cm?'])
    assert.equal(tools.answer(prompt),undefined,prompt);
});
test('tracks state transfers and refuses underdetermined transfers',()=>{
  const start='Bea has a red flag, Rin has a blue flag, and Theo has a ball. ';
  assert.equal(tools.answer(start+'Bea and Theo trade. Then, Rin and Theo swap. What does Rin have now?'),'a red flag');
  for(const move of ['Bea and Alex trade.','Rin and Theo might trade.','Bea and Rin swap. Then the coach takes the flag.'])
    assert.equal(tools.answer(start+move+' What does Rin have now?'),undefined);
});
test('rank must follow in every ordering',()=>{
  const start='The runners are: Tess, Ben, and Sid. Tess finished before Ben. ';
  assert.equal(tools.answer(start+'Ben finished before Sid. Who finished second?'),'Ben');
  assert.equal(tools.answer(start+'Who finished second?'),undefined);
  assert.equal(tools.answer(start+'Ben finished before Tess. Who finished first?'),undefined);
});
test('interval lookup accepts adjacent boundaries and rejects conflicts or multiple answers',()=>{
  const q='The clinic opens at 9 am and closes at 2 pm. We have a visit from 10 am to 12 pm. Which hour is free?\nChoices:\n(A) 9 am to 10 am\n(B) ';
  assert.equal(tools.answer(q+'11 am to 12 pm'),'(A)');
  assert.equal(tools.answer(q+'12 pm to 1 pm'),undefined);
  assert.equal(tools.answer(q+'10 pm to 9 am'),undefined);
});
test('calculates only explicitly defined business and capacity metrics',()=>{
  for(const [prompt,result] of [
    ['What is our CAC with $2,000 in acquisition costs and 40 new customers?',/^\$50\.00 per new customer/],
    ['Calculate ROAS for $1,250 in attributed revenue on $250 ad spend',/^5×/],
    ['What’s the runway with $120,000 cash and $5,000 monthly net burn?',/^24 months/],
    ['Gross margin on $15000 revenue with $9000 COGS',/^40%/],
    ['Utilization with 18 occupied beds out of 20 available beds',/^90%.*2 unallocated/],
    ['Conversion rate for 14 signups from 160 visitors',/^8\.75%/]
  ])assert.match(tools.answer(prompt),result,prompt);
  for(const prompt of ['CAC with $50 spend and 0 new customers','Runway with $100 cash and €20 monthly net burn',
    'Utilization for 4 occupied beds of 3 beds','Conversion rate for 2 signups from 0 visits',
    'Gross margin on $12,50 revenue with $1 COGS','Gross margin on $10 revenue and $5 cogs and advise me'])
    assert.equal(tools.answer(prompt),undefined,prompt);
});

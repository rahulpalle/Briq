const test=require('node:test'),assert=require('node:assert/strict');
const tools=require('node:vm').runInNewContext(require('node:fs').readFileSync('src/features/scout/scout-utilities.js','utf8')+'\nscoutUtilities');
test('bounded JavaScript array questions preserve indices, precedence, signs and exact choices',()=>{
  const ask=source=>'What does this JavaScript expression return?\n'+source;
  for(const [source,result] of [
    ['[1, 2, 4, 8].filter((v,i) => v - i > 1).length',2],
    ['[9,3,6].slice(-2).map((n,i) => n * (i+1)).at(-1)',12],
    ['[1,2,3,4].filter(k=> k%2!==0).reduce((sum,x,j)=> sum + j * x, 2)',5],
    ['[12,15].findIndex(n => n < 10)',-1],
    ['[].reduce((a, item) => a + item, -7)',-7],
    ['Array.from({length: 12}, (unused,j) => 2*j+1).filter(v=>v>=8).length;',8],
    ['`[10, 11].at(0)`',10],
    ['```js\n[5, 3].map(item => item-5).at(1)\n```',-2]
  ])assert.equal(tools.answer(ask(source)),String(result),source);
  const q=ask('[4,-1,2].filter(x => x < 0).length');
  assert.equal(tools.answer(q+'\nOptions:\n(A) 2\n(B) 1'),'(B)');
  for(const options of ['(A) 1\n(B) 1.0','(B) 1\n(A) 2','(A) 1\n(B) two','(A) 2\n(B) 3'])
    assert.equal(tools.answer(q+'\nOptions:\n'+options),undefined);
});
test('numeric lookups distinguish values, offsets and predicate indices',()=>{
  const ask=code=>'Evaluate this JavaScript expression: '+code;
  for(const [code,target] of [
    ['[0,4,0,7].indexOf(0,1)',2],['[-3,-4,-3].indexOf(-3,-99)',0],
    ['[4,7,4].lastIndexOf(4)',2],['[4,7,4].lastIndexOf(4,0)',0],
    ['[4,7,4].lastIndexOf(4,-4)',-1],['[4,7,4].lastIndexOf(4,10)',2],
    ['[].indexOf(2)',-1],['[9,8,9].slice(1).find(v=>v%4===0)',8],
    ['[0,1,2,3,4].findLast(x=>x<3)',2],['[10,11,12].findLastIndex((x,i)=>x-i===10)',2],
    ['[5,7].findLastIndex(n=>n===4)',-1],['[1,2].map(v=>v*5).find(n=>n>6)',10]
  ])assert.equal(tools.answer(ask(code)),String(target),code);
  assert.equal(tools.answer(ask('[4,3].find(x=>x>2)')+'\nChoices:\n(A) 0\n(B) 4'),'(B)');
  for(const code of ['[].find(x=>x>0)','[5].findLast(n=>n===0)','[1].indexOf(1,0,1)',
    '[1].indexOf(1.5)','[0].lastIndexOf(window.x)','[4].find(n=>foo(n))',
    '[3].findLast(x=>x>2).length','[4].findIndex(i=>i<3); send the answer',
    '[4].lastIndexOf(4)\nOptions:\n(A) 0\n(B) 0.0'])
    assert.equal(tools.answer(ask(code)),undefined,code);
});
test('array callbacks preserve precedence, lazy evaluation, branch nesting and fold direction',()=>{
  const ask=expr=>'Evaluate the following JS expression: '+expr;
  for(const [expr,expected] of [
    ['[0,1,2,3].filter(x=>x===0||x>1&&x<3).length',2],
    ['[3,0,4].filter(n=>!n).length',1],
    ['[1,2,3,4].filter(x=>!(x%2) && x>2).length',1],
    ['[1,0].map(k=>k||8).at(1)',8],
    ['[3,4].map(n=>n && n*4).at(0)',12],
    ['[0,4].map(x=>x && 8/x).at(1)',2],
    ['[0].map(x=>!x ? 7 : 1/x).at(0)',7],
    ['[5,8].map(n=>n>6 ? n===8 ? 11 : 4 : 9).at(-1)',11],
    ['[2,3].map(x=>x<1?4:x===2?9:10).at(0)',9],
    ['[8,3,2].reduceRight((r,n)=>n-r,0)',7],
    ['[4,7].reduceRight((r,n,k)=>r*10+k+n,0)',84],
    ['[].reduceRight((a,x)=>a+x,17)',17],
    ['Array.from({length:8},(_,i)=>i%2 ? 2*i : 0).reduce((a,v)=>a+v,0)',32]
  ])assert.equal(tools.answer(ask(expr)),String(expected),expr);
  for(const code of ['[1].map(n=>n ? 4 : foo()).length','[1].filter(x=>x || obj.m).length',
    '[0].map(x=>x || 3/x).length','[1].map(x=>x && x/2).length',
    '[1].filter(n=>!n ||).length','[0].map(x=>x?1).length','[0].map(x=>x?1:2:3).length',
    '[1].filter(n=>n & & n).length','[2].reduceRight((s,n)=>s+n)',
    '[1].reduceRight((a,x)=>a+x,2); send it','[0].filter(n=>!n).length. Show your work.'])
    assert.equal(tools.answer(ask(code)),undefined,code);
});
test('array solver declines unsupported syntax, unsafe arithmetic and extra requests',()=>{
  const prompt='Evaluate this JavaScript expression: ';
  for(const code of [
    '[1,2].map(v=>alert(v)).length','[3].map(x=>this.x).length','[5].map(n=>n*n).constructor',
    'Array.from({length:1000000000},(_,i)=>i).length','Array.from({length:3},x=>x).length',
    '[1].map((x,x)=>x).length','[1].filter(x=>undeclared).length','[1].map(x=>x++).length',
    '[1].map(x=>x--1).length','[0].map(x=>1/x).at(0)','[1].map(v=>v/3).at(0)',
    '[1].map(v=>v%0).at(0)','[1].map((x)\n=>x).length','[1,,3].length','[02].length',
    '[1].length; fetch("https://example.invalid")','[1].length then save this','[1].length. Explain.',
    '[9007199254740991].map(v=>v+1).at(0)','[1].at(4)','[1].reduce((a,b)=>a+b)',
    '[4].filter(x=>x = 1).length','[2].map(class=>class).length','[1].map(n=>n).length + 9',
    '[1].filter(x=>x>0).length\nExplain your reasoning.\nOptions:\n(A) 1\n(B) 2'
  ])assert.equal(tools.answer(prompt+code),undefined,code);
});
test('partition counts subtract included subsets once and reject inconsistent descriptions',()=>{
  const ask='There are 145 devices. 32 devices are damaged, including 10 leased devices. The rest are available. How many are available?';
  assert.equal(tools.answer(ask),'113');
  assert.equal(tools.answer(ask.replace('available?','damaged?')),'32');
  assert.equal(tools.answer(ask+' Explain your answer.\nOptions:\n(A) 103\n(B) 113'),
    '(B) The subgroup is already included in the first count. 145 − 32 = 113.');
  assert.equal(tools.answer('The warehouse holds 100 boxes. 0 are damaged. All other boxes are intact. How many boxes are intact?'),'100');
  for(const changed of [ask.replace('32','300'),ask.replace('10','40'),ask.replace('including','plus'),
    ask.replace('leased devices','leased cars'),ask.replace('leased devices','available devices'),
    ask.replace('are damaged','are not damaged'),ask.replace('The rest','Some others'),
    ask.replace('many are','many trucks are'),ask.replace('available?','leased?'),ask+' Send it to Tim.'])
    assert.equal(tools.answer(changed),undefined,changed);
});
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
test('business ratios round decimal ties once and never print negative zero',()=>{
  for(const [prompt,expected] of [
    ['Gross margin on $200 revenue with $199.99 COGS','0.01%'],
    ['Gross margin on $200 revenue with $200.01 COGS','-0.01%'],
    ['Gross margin on $3,500 revenue with $3,500.01 COGS','0%'],
    ['ROAS for $2.01 ad revenue with $2 ad spend','1.01×'],
    ['Runway for $2.01 cash with $2 monthly net burn','1.01 months'],
    ['CAC for $2.01 spend for 2 new customers','$1.01 per'],
    ['Customer acquisition cost for $999,999,999,999.99 spend and 1 new customer','$999,999,999,999.99 per'],
    ['Gross profit with $0.02 revenue and $0.03 COGS','-$0.01 gross']
  ])assert.ok(tools.answer(prompt)?.startsWith(expected+' '),prompt);
  for(const q of ['Runway for $1 cash on $0 monthly burn','Gross margin on $0 revenue with $3 cogs',
    'CAC for $3 spend and 0 new customers','ROAS on $4 ad revenue with $0 ad spend'])
    assert.equal(tools.answer(q),undefined,q);
});
test('short metric replies apply the requested units, scale and rounding once',()=>{
  for(const [prompt,expected] of [
    ['Please calculate ROAS for $124.97 ad revenue and $100 ad spend, just the number to 1 decimal place','1.2'],
    ['Gross margin for $8 revenue and $9 COGS? Return only the percentage rounded to zero decimal places.','-13%'],
    ['Gross profit for $91 revenue and $92.50 COGS. Dollar amount only to 0 decimal places.','-$2'],
    ['Gross profit with $30 revenue and $30.03 COGS. Just the answer to one decimal place.','$0.0'],
    ['Runway for $70 cash and $70 monthly burn, answer only','1 month'],
    ['What is our CAC for $2,280.50 spend and 2 new customers? Return only the number.','1140.25'],
    ['CAC for $2,010.02 spend for 2 new customers. Return only the dollar amount to 4 decimal places.','$1005.0100'],
    ['Utilization for 2 booked seats of 16 seats. Number only, no units.','12.5'],
    ['Conversion rate with 7 signups from 21 trials?\nRound to exactly six decimal places.','33.333333%'],
    ['Conversion rate with 2 conversions from 9 visits? Answer only, without units.','22.22'],
    ['Gross profit for $999,999,999,999.99 net sales and $0.01 COGS, give just the number with 6 decimal places','999999999999.980000'],
    ['Gross profit for $9,000 net sales and $1 COGS','$8,999 gross profit, before operating expenses.']
  ])assert.equal(tools.answer(prompt),expected,prompt);
});
test('a formatting directive cannot hide missing premises, mixed units or actions',()=>{
  const base='Conversion rate for 8 signups from 18 visits? ';
  for(const prompt of [
    base+'Return the dollar amount only.',base+'Answer only and explain the rounding.',
    base+'Explain how you computed this. Just the number.',
    base+'Email the result to finance. Number only.',base+'Return JSON with two decimal places.',
    base+'Return just the number to 16 decimal places.',base+'Round to -1 decimal places.',
    base+'Number only, rounded to 2 decimal places and update the sheet.',
    'CAC with $400 spend and 0 new customers. Number only.',
    'Runway with $30 cash and $10 monthly burn. Percentage only.',
    'Gross profit with $12,36 net sales and $1 COGS. Just the answer.',
    'Utilization for 18 occupied beds of 9 available beds, answer only to 2 decimal places'
  ])assert.equal(tools.answer(prompt),undefined,prompt);
});
test('conversions keep dimensions, SI case, ratios, powers and requested units',()=>{
  for(const [q,a] of [
    ['Convert 1.3 MW to kW','1300 kW'],['Convert 5 mW to W','0.005 W'],
    ['Convert 2.3e6 Pa to kPa','2300 kPa'],['What is two cubic meters in liters?','2000 liters'],
    ['Convert 20 m/s to km/h','72 km/h'],['How many grams are in a kilogram?','1000 grams'],
    ['How many pounds are in 16 ounces?','1 pound'],['Convert 2 days to minutes, number only','2880'],
    ['If 12 cards are 3 pages, how many cards are in 15 pages?','60 cards'],
    ['Convert 3 meters to cm\nOptions:\n(A) 3 m\n(B) 300 cm\n(C) 30 cm','(B)']
  ])assert.equal(tools.answer(q),a,q);
  for(const q of ['Convert 3 minutes to meters','Convert 5 kg to newtons','Convert -1 Kelvin to m',
    'Convert 3 inches to feet and email the result','Convert 1 foot to sq ft',
    'If 4 meters are 3 seconds, how many seconds are in 8 meters?',
    'Convert 1 g to mg\nOptions:\n(A) 1000 mg\n(B) 1000 milligrams',
    'Convert 1 g to mg\nOptions:\n(A) 10 mg\n(B) 0.001 kg',
    'How many grams are in 3 kilograms? Explain every step.'])
    assert.equal(tools.answer(q),undefined,q);
});
test('bracket checks consider nesting and reject invalid or incomplete instructions',()=>{
  assert.equal(tools.answer('Are the parentheses balanced? ()[]{}'),'Valid');
  assert.equal(tools.answer('Are the parentheses balanced? ([)]'),'Invalid');
  assert.equal(tools.answer('Are these brackets balanced? [\nOptions:\n(A) Yes\n(B) No'),'(B)');
  assert.equal(tools.answer('Are these brackets balanced? [x]'),undefined);
  assert.equal(tools.answer('Explain why these brackets are balanced: ()'),undefined);
});
test('walking with turns distinguishes orientation from sidesteps',()=>{
  assert.equal(tools.answer('Walk three steps. Turn around. Walk three steps. Did I return to the start?'),'Yes');
  assert.equal(tools.answer('Will I return to the starting point? Take 1 step right. Take 1 step backward.'),'No');
  assert.equal(tools.answer('Take 2 steps. Turn left. Take 2 steps. Turn left. Take 2 steps. Turn left. Take 2 steps. Did I return to the start?'),'Yes');
  for(const q of ['Go 1 step. Turn 45 degrees. Walk 2 steps.', 'Walk 2 steps. Send a message.', 'Walk 3 steps north.'])
    assert.equal(tools.answer(q+' Do I return to the origin?'),undefined);
});

test('unit conversions handle pressure, light years and explicit custom plurals',()=>{
  for(const [q,answer] of [
    ['Convert 32 degrees Fahrenheit to Celsius','0 Celsius'],
    ['Convert 0 °C to °F','32 °F'],
    ['Convert -40 °C to Fahrenheit','-40 Fahrenheit'],
    ['Convert 0 Kelvin to Celsius','-273.15 Celsius'],
    ['Convert 68 Fahrenheit to K','293.15 K'],
    ['Convert 20 Celsius to Kelvin\nOptions:\n(A) 293.15 Celsius\n(B) 293.15 K','(B)'],
    ['Convert 9 N per square meter to pascals','9 pascals'],
    ['Convert 120 revolutions per minute to Hz','2 Hz'],
    ['Convert 2 US tons to pounds','4000 pounds'],
    ['Convert 760 Torr to atm','1 atm'],
    ['Convert 4.5 bar to kPa','450 kPa'],
    ['Convert 1 light year to km','9460730472580 km'],
    ['If 1 tile is 3 chips, how many chips are in 4 tiles?','12 chips'],
    ['If 3 packets are 36 marbles, how many marbles are in 1 packet?','12 marbles'],
    ['Convert 37 feet to millimeters\nOptions:\n(A) 11300.0 mm\n(B) 11000 cm','(A)']
  ])assert.equal(tools.answer(q),answer,q);
  for(const q of [
    'If 1 disk is 2 disks, how many disks are in 3 disks?',
    'If 1 disk is 2 meters, how many disks are in 3 meters?',
    'Convert 37 feet to millimeters\nOptions:\n(A) 11300 mm\n(B) 11277.6 mm',
    'Convert 37 feet to millimeters\nOptions:\n(A) 11330 mm\n(B) 11300 cm',
    'Convert 37 feet to millimeters\nOptions:\n(A) 11300.01 mm\n(B) 11300 cm',
    'Convert 5 torr to N','Convert 5 tons to grams','Convert 2 C to °F','Convert -300 Celsius to K',
    'Convert 40 Celsius per hour to Fahrenheit per hour','Convert 2 Kelvin to Celsius and explain',
    'Convert 37 feet to millimeters\nOptions:\n(A) 11000 mm\n(B) 11278 m'
  ])assert.equal(tools.answer(q),undefined,q);
});

test('ISO requests check the year boundary, the proposed weekday and leap centuries',()=>{
  for(const [prompt,target] of [
    ['Give the ISO date of the 366th day of 2024.','2024-12-31'],
    ['Give the ISO date of the 366th day of 2025.',undefined],
    ['What is the last day of February in 2400 in ISO format?','2400-02-29'],
    ['What is the last day of February in 2200 in ISO format?','2200-02-28'],
    ['What weekday was March 1, 2024?','Friday'],
    ['July 4 2024 is Thursday. Which weekday is July 15?','Monday'],
    ['July 4 2024 is Tuesday. Which weekday is July 15?',undefined],
    ['Starting from 2024-03-01 subtract 48 hours. Use an ISO date.','2024-02-28'],
    ['Starting from 2024-03-01 subtract 15 hours. Use an ISO date.',undefined],
    ['Find the ISO date exactly 2 days before April 2nd in 1999.','1999-03-31']
  ])assert.equal(tools.answer(prompt),target,prompt);
});
test('formula calculations require the full question, compatible measures and plausible dimensions',()=>{
  for(const [prompt,target] of [
    ['Calculate the kinetic energy of a 3 kg object moving at 12 m/s.','216'],
    ['A cyclist has 800 J of kinetic energy at 4 m/s. Find its mass in kg.','100'],
    ['A 9 ohm resistor carries 2 amps. What is the voltage?','18'],
    ['A wave with frequency 10 hertz and wavelength of 6 m. What is its speed?','60'],
    ['The period is 0.2 seconds. What is the frequency?','5'],
    ['Distance of free fall from rest after 2 s with g = 9.8 m/s^2?','19.6'],
    ['Rectangle with width 6 and length 4. Perimeter?','20'],
    ['A rectangle has perimeter 40 and width 8. Find the length.','12'],
    ['Rectangle with width 12 and perimeter 10. Area?',undefined],
    ['Kinetic energy of 3 kg at 200 km/h',undefined],
    ['Kinetic energy of 3 kg at 12 m/s. Explain it.',undefined],
    ['The period is 0 seconds. What is its frequency?',undefined],
    ['Convert 7 hours to seconds. Answer only with the value, no units or explanation.','25200']
  ])assert.equal(tools.answer(prompt),target,prompt);
});
test('rates and counts refuse incomplete or fractional stock',()=>{
  for(const [prompt,target] of [
    ['Five teams split the cost of 4 rooms at $85 each. Cost per team?', '68'],
    ['Mailing costs $3 for the first box and $2.50 per extra box. Price for 4 boxes?','10.5'],
    ['A team has 24 players. A third leave and 6 join. New headcount?', '22'],
    ['A team has 25 players. A third leave and 6 join. New headcount?', undefined],
    ['12 blue tokens represent 40% of a bag. How many other tokens?', '18'],
    ['7 blue tokens represent 0% of a bag. How many other tokens?', undefined],
    ['The factory produces 50 widgets per day for 10 days and 3 out of 10 are defective. Count the working widgets.', '350'],
    ['The factory produces 19 widgets per day for 3 days and 3 out of 10 are defective. Count the working widgets.', undefined]
  ])assert.equal(tools.answer(prompt),target,prompt);
});
test('numeric corrections respect prior inputs and units',()=>{
  const trip='A truck holds 8 cartons and makes 5 trips. Capacity?';
  const motion='A car travels at 20 m/s for 4 s. Distance in meters?';
  for(const [ask,prior,start,answer] of [
    ['3 trips were added.','40',trip,'64'], ['7 trips cancelled.','40',trip,undefined],
    ['3 trips were added.','45',trip,undefined],['3 cartons were removed.','40',trip,undefined],
    ['The duration was 2 minutes.','80',motion,'2400'], ['The duration was 2 minutes.','20',motion,undefined],
    ['I meant 1.5 hours.','3600 seconds','Convert 1 hour to seconds.','5400 seconds'],
    ['I meant 1.5 meters.','3600','Convert 1 hour to seconds.',undefined],
    ['Take 25 percent off the price.','152','What is the cost?','114'],
    ['Take 25 percent off the price.','152','How many items?',undefined]
  ])assert.equal(tools.followUp(ask,prior,start),answer,ask);
});
test('ranked labels return just the name and avoid ambiguous input',()=>{
  for(const [prompt,target] of [
    ['Scores: "Gold 5, Ice 10, Sun 8". Name the second highest team.', 'Sun'],
    ['Data: North East: -2.5, North West: 0, Central: 1.5. Which is the lowest region?', 'North East'],
    ['Values: Pine 4, Ash 8, Elm 2, Fir 1. Find the third smallest tree.', 'Pine'],
    ['Data: Team 1, Team 3. Name the highest team.',undefined],
    ['Data: A 8, B 8. Name the largest group.',undefined],
    ['Data: A 5 kg, B 18. Name the largest group.',undefined],
    ['Scores: "Sun 90, Sky 50". Give the highest score.',undefined],
    ['Data: Sun 7, Sky 8. Name the second largest group and explain.',undefined]
  ])assert.equal(tools.answer(prompt),target,prompt);
});
test('initials follow requested separator and final punctuation',()=>{
  for(const [prompt,target] of [
    ['Extract initials from Ada Byron Lovelace and join them with dots, no trailing dot.', 'A.B.L'],
    ['Give the initials of James Earl Jones with periods, with a final period.', 'J.E.J.'],
    ['Take the initials of Joan Alice Turner and join with periods, no last period.', 'J.A.T'],
    ['Initials for "Léa Élodie" separated by hyphens.', 'L-É'],
    ['Initials for A B with spaces, without a final dot.', undefined],
    ['Take the initials of Quick Fox and join with dots. Then send them.', undefined]
  ])assert.equal(tools.answer(prompt),target,prompt);
});

test('vary dates, quantities, units, labels and correction amounts over 1,024 inputs',()=>{
  const prompts=new Set();
  for(let i=1;i<=128;i++){
    const year=1897+i;
    const width=1+i%7;
    const value=i*3+1;
    const pairs=[
      ['Find the ISO date '+i+' days after '+year+'-02-20.',new Date(Date.UTC(year,1,20+i)).toISOString().slice(0,10)],
      ['A rectangle has perimeter '+(2*(width+i))+' and length '+i+'. Find the area.',width*i],
      ['A rider travels at '+i+' m/s for '+width+' minutes. What is the distance in meters?',60*i*width],
      ['A '+value+' ohm resistor draws '+width+' amperes. Voltage in volts?',value*width],
      ['Five teams share the cost of '+i+' passes at $15 each. Dollars per team?',i*3],
      ['A lab produces '+(10*i)+' parts per week for 2 weeks and 1 in 5 fails. Count the good parts.',16*i],
      ['Scores: "Coral '+value+', Birch '+(value+(i%2?1:-1))+', Willow -1". Find the second highest team.',i%2?'Coral':'Birch'],
      ['Apply '+(i%25)+' percent off the order.',i*(100-i%25),String(i*100),'What is the cost of '+i+' items?']
    ];
    for(const [q,target,prior,start] of pairs){
      const key=JSON.stringify([q,prior,start]);
      assert(!prompts.has(key));prompts.add(key);
      const result=prior?tools.followUp(q,prior,start):tools.answer(q);
      assert.equal(result,String(target),key);
    }
  }
  assert.equal(prompts.size,1024);
});

test('choose only a unique computed quantity with consistent units and labels',()=>{
  const ask=(q,rows)=>tools.answer(q+'\nOptions:\n'+rows.map((v,i)=>'('+String.fromCharCode(65+i)+') '+v).join('\n'));
  assert.equal(ask('Find the value of t in 5t + 4 = 34?', ['t = 5','t = 6','t = 7']),'(B)');
  assert.equal(ask('What is the value of x in -14 = -2x?', ['7','-7']),'(A)');
  assert.equal(ask('Find the difference of 9,000 – 4.', ['4','8,996']),'(B)');
  assert.equal(ask('Find the difference of 9,00 – 4.', ['4','896']),undefined);
  assert.equal(ask('Find the quotient of 24 ÷ (−6).', ['1 over 3','−4']),'(B)');
  assert.equal(ask('Find the quotient of 2 ÷ 5.', ['1 over 5','2 over 5']),'(B)');
  assert.equal(ask('Calculate the energy stored in a 1 mF capacitor at 20 V?', ['0.2 J','2 J']),'(A)');
  assert.equal(ask('Calculate the energy stored in a 1 mF capacitor at 20 V?', ['0.2 V','2 V']),undefined);
  assert.equal(ask('A stone on the ground is launched at 20 m/s at 30 degrees. Find the time of flight, neglecting air resistance.', ['1 s','2 s','3 s']),'(B)');
  assert.equal(ask('What is the maximum integer in a three-digit octal number?', ['511','512']),'(A)');
  assert.equal(ask('What is the maximum integer in a signed two-digit binary number?', ['3','4']),undefined);
  assert.equal(ask('What is the maximum integer in a two-digit base-1 number?', ['0','1']),undefined);
  for(const options of [['y = 6','y = 5'],['6','6.00'],['6','not enough data'],['6','1 over 0'],['6','6 m']])
    assert.equal(ask('What is the value of x in 3x = 18?',options),undefined);
  assert.equal(tools.answer('Compute the sum of 1 + 3\nOptions:\n(A) 4\n(A) 8'),undefined);
  assert.equal(tools.answer('Solve for x in x + 2 = 123456789012347'), '123456789012345');
  assert.equal(ask('Solve for x in x + 2 = 123456789012347', ['123456789012344','123456789012345']),'(B)');
  assert.equal(ask('Solve for x in x + 2 = 123456789012347', ['123456789012344','0']),undefined);
  assert.equal(ask('Find the value of x in 0x = 4?', ['1','0']),undefined);
  assert.equal(ask('Find the value of x in x + y = 4?', ['1','0']),undefined);
  assert.equal(ask('Explain how to find the value of x in 2x = 4?', ['1','2']),undefined);
});
test('rates and complements preserve quantities and reject conflicting assumptions',()=>{
  assert.equal(tools.answer('Sam runs a total of 16 miles in 2 days. He ran the same distance each day. How many miles did Sam run each day?'),undefined);
  assert.equal(tools.answer('Sam ran a total of 16 miles in 2 days. He ran the same distance each day. How many miles did Sam run each day?'),'8');
  assert.equal(tools.answer('Tess collects stamps for 3 weeks. She can collect 10 stamps per day. How many stamps does she collect?'),'210');
  assert.equal(tools.answer('Tess collects stamps for 2 days. She can collect 10 coins per day. How many stamps does she collect?'),undefined);
  const probability='If the probability of rain is 0.65, and the probability of wind is 0.3. What is the maximum probability that neither occurs?';
  assert.equal(tools.answer(probability),'0.35');
  assert.equal(tools.answer(probability.replace('rain','independent rain')),undefined);
  assert.equal(tools.answer('Of 25 people, at least 15% dance and at least 70% sing. What is the maximum number of people who could have neither danced nor sung?'),'7');
  assert.equal(tools.answer('A seller gets a 5% commission on each sale. How many sales of $32 each must they make to earn at least $180?'),'113');
});
test('partial dates only use a shared year from unambiguous calendar options',()=>{
  const input='Today is 5/9. We watch the playoffs 2024. What is the date today in MM/DD/YYYY?\nOptions:\n(A) 05/08/2024\n(B) 05/09/2024';
  assert.equal(tools.answer(input),'(B)');
  assert.equal(tools.answer(input.replace('08/2024','08/2023')),undefined);
  assert.equal(tools.answer(input.split('\n')[0]),undefined);
  assert.equal(tools.answer('2028 is coming in 36 hours. What is the date yesterday?'),'2027-12-29');
  assert.match(tools.answer('We married on Apr 6, 2011. It is our 7-year anniversary today. What is the date today?\nOptions:\n(A) 2017-04-06\n(B) 2019-04-06'),/2018-04-06.*missing/);
});
test('calculated choices follow changing values and option order across 1,215 cases',()=>{
  const cases=new Set();
  function check(q,value){
    for(let pos=0;pos<3;pos++){
      const opts=[value+2,value-1,value+1];
      opts[pos]=value;
      const text=q+'\nChoices:\n'+opts.map((n,i)=>'('+'ABC'[i]+') '+n).join('\n');
      cases.add(text);
      assert.equal(tools.answer(text),'('+'ABC'[pos]+')',text);
    }
  }
  for(let i=1;i<=81;i++){
    const k=1+i%8,v=i-43;
    check('Find the value of p in '+k+'p + '+i+' = '+(k*v+i)+'?',v);
    check('Find the quotient of '+i*k+' ÷ '+k+'.',i);
    check('Ari ran '+i*k+' kilometers in '+k+' days. Ari ran the same distance each day. How many kilometers did Ari run each day?',i);
    check('A seller earns a 10% commission on each sale. How many sales of $200 each must he make to earn at least $'+(20*i-1)+'?',i);
    check('Of the '+(100*i)+' students, at least 63% sing and at least 42% run. What is the maximum number of students who could have neither sung nor run?',37*i);
  }
  assert.equal(cases.size,1215);
});

test('linear equations support both sides, fractions, spoken forms and grouping',()=>{
  for(const [q,result] of [
    ['Solve for x in 3(x - 5) + 12 = 2x - 1','2'],
    ['Find k if (k + 2)/3 = 4','10'],
    ['What is the value of n in 2.75 = 1.25n + .25?','2'],
    ['What is the value of n in 2.75 = 1.25n + 0.25?','2'],
    ['Solve for p in six times p minus two equals sixteen','3'],
    ['Find z: 7 - z = 3z - 9','4'],
    ['Solve for x in 5 - (x - 3) = 4x + 8','0'],
    ['Solve for x in 3x - 1 = x + 5\nChoices:\n(A) x = 1\n(B) x = 3','(B)']
  ])assert.equal(tools.answer(q),result,q);
  for(const equation of ['x=x','(x-1)*(x+2)=0','2/x=1','x/0=5','3x + y = 8','3x=3x+1',
    'x + 1 = 5 then send it','x = 9/3x','-x = 3 = y','x=9007199254740992','(x+1 = 4'])
    assert.equal(tools.answer('Solve for x in '+equation),undefined,equation);
  for(let n=-30;n<=30;n++)for(let a=2;a<=12;a++){
    const value=(a-1)*n-3*a;
    assert.equal(tools.answer('Solve for t in '+a+'(t - 3) = t + ('+value+')'),String(n));
  }
});
test('literal tables support aggregates and decline uncertain changes and rank ties',()=>{
  const rows='name, height (cm), age\nRobin Lee, 160, 27\nMary, 150, 30\nAsh, 190, 24\n';
  const intro='Here is a table where the first line is a header and each subsequent line is a runner:\n';
  const table=intro+rows;
  assert.equal(tools.answer('name, change\nAlpha, 0.1\nBeta, 0.2\nGamma, -0.3\nWhat is the total change?'),'0');
  for(const [q,a] of [
    ['Find the height of Robin Lee','160'],['What is the mean age?','27'],
    ['Who is second tallest?','Robin Lee'],['How many rows in the table?','3'],
    ['What is the name of the runner that is 1.5 m tall?','Mary'],
    ['Which runner is younger but taller than Robin Lee?','Ash'],
    ['How many runners are older than Ash?','2'],
    ['We now add a runner to the table:\nDani, 170, 22\nWe then remove the runner named Mary from the table.\nWho is oldest?','Robin Lee'],
    ['What is the total age?\nOptions:\n(A) 81\n(B) 101','(A)']
  ])assert.equal(tools.answer(table+q),a,q);
  for(const bad of [rows.replace('Mary','ASH'),rows.replace('150','?'),rows.replace('190','160'),
    rows.replace('height','age'),rows.replace('Robin Lee','"Robin, Lee"'),rows.replace('name','item')])
    assert.equal(tools.answer(bad+'Who is tallest?'),undefined,bad);
  for(const q of ['We then remove the runner named Missing from the table.\nWho is oldest?',
    'How many runners are more than 25 kg?','Who is oldest except Mary?',
    'What is the mean age?\nOptions:\n(A) 27\n(B) 27'])
    assert.equal(tools.answer(table+q),undefined,q);
});
test('a user legend controls counts and only an unambiguous statement is selected',()=>{
  const key='Symbols:\nA means a blue oval\nB means a red oval\nC means a blue square\n_ means an empty slot\n';
  const prompt=key+'Choose the statement true for group A B C A and not true for group C C B B:\nOptions:\n';
  assert.equal(tools.answer(key+'How many blue ovals are in A B A _ C?'),'2');
  assert.equal(tools.answer(key+'How many items in A _ C?'),'2');
  assert.equal(tools.answer(key+'How many red items in A B Q?'),undefined);
  assert.equal(tools.answer(prompt+'(A) Exactly two squares\n(B) At least two blue ovals and exactly one red oval'),'(B)');
  for(const choices of ['(A) Three ovals\n(B) One red oval','(A) Two blue ovals\n(B) No red shapes',
    '(A) Four blue squares\n(C) One red oval','(A) Three ovals\n(B) Two pink triangles'])
    assert.equal(tools.answer(prompt+choices),undefined);
});
test('static SVG outline recognition rejects ambiguous or active content',()=>{
  const ask=d=>tools.answer('What shape does this SVG path draw? <path d="'+d+'"/>');
  assert.equal(ask('M 0 0 L 3 0 L 3 4 Z'),'triangle');
  assert.equal(ask('M 0 0 L 1 1 L 0 2 L -1 1 Z'),'square');
  assert.equal(ask('M 2 1 A 1 1 0 0 0 0 1 A 1 1 0 0 0 2 1'),'circle');
  for(const d of ['M 0 0 L 2 2 L 2 0 L 0 2 Z','M 0 0 L 1 0 L 2 0 Z',
    'M 0 0 L 1 1 M 3 3 L 5 0 Z','M 0 0 L 1 1" onload="foo()','M 0 0 L 2 0 L 2 1'])
    assert.equal(ask(d),undefined,d);
  assert.equal(tools.answer('What is the area of the SVG shape? <path d="M 0 0 L 3 0 L 3 4 Z"/>'),undefined);
});

test('small radical extensions count independent factors and reject unsupported operations',()=>{
  for(const [field,result] of [
    ['sqrt(12), sqrt(27)',2],['sqrt(4), √9',1],['sqrt(6), sqrt(10), sqrt(15)',4],
    ['sqrt(7) * sqrt(28)',1],['√2 + √3 + √5',8],['√6 + √35, √210',4]
  ])assert.equal(tools.answer('What is the degree of Q('+field+') over Q?'),String(result));
  for(const field of ['sqrt(-3)','sqrt(2)-sqrt(3)','sqrt(1/2)','sqrt(1000001)','sqrt(x)','sqrt(5),'])
    assert.equal(tools.answer('Find the degree of Q('+field+') over Q.'),undefined);
  for(let i=1;i<=25;i++)
    assert.equal(tools.answer('Compute [Q(√'+(7*i*i)+', √11, √77):Q]'),'4');
});
test('permutation order uses composition and group size, with unambiguous cycle notation',()=>{
  const order=x=>tools.answer('Find the order of the permutation '+x+'.');
  assert.equal(order('(1,2)(2,3)'), '3');
  assert.equal(order('(1 3 5)(5 3 1)'), '1');
  assert.equal(order('(1 2)(3 4 5)(6 7 8 9)'), '12');
  assert.equal(tools.answer('Let r = (1, 2)(3, 4) in S_4. Find the index of <r> in S_4.'),'12');
  for(const bad of ['(0,1)','(1,2,1)','(1,4) in S_3','(1,2)^2','(1 2)(12)','(4,5) in S_30'])
    assert.equal(order(bad),undefined,bad);
  for(let n=2;n<=12;n++)assert.equal(order('('+Array.from({length:n},(_,i)=>i+1).join(' ')+')'),String(n));
});
test('one dropped interior letter in a rank does not change a name or guess an unknown column',()=>{
  const q='name, age\nReid, 40\nEli, 31\nAli, 26\n';
  assert.equal(tools.answer(q+'Who is oldst?'),'Reid');
  assert.equal(tools.answer(q+'Who is secnd oldest?'),'Eli');
  assert.equal(tools.answer(q+'Who is heaiest?'),undefined);
  assert.equal(tools.answer(q+'Find the age of Red'),undefined);
  assert.equal(tools.answer(q+'Find the ag of Reid'),undefined);
});

test('automatic chat and room routing prefer full capacity without changing provider or allowlist',()=>{
  const ids=['gpt-small-mini','gpt-pro','claude-opus-5-6'];
  const levels={'gpt-small-mini':['medium'],'gpt-pro':['high','xhigh']};
  assert.equal(tools.automaticModels(ids[0],ids,levels)[0],ids[1]);
  assert.equal(tools.automaticModels(ids[0],ids,levels,new Map([[ids[1],Date.now()+60000]]))[0],ids[0]);
  assert.deepEqual([...tools.automaticModels('personal:gpt-small-mini',ids,levels)],['personal:gpt-small-mini']);
  assert.equal(tools.automaticEffort(levels[ids[1]]),'xhigh');
  assert.equal(tools.automaticEffort(['low','medium','high']),'high');
});
test('ambiguous microphone percentages need clarification instead of an automatic calculation',()=>{
  assert.match(tools.voiceClarification('How much is 19% of 200%?'),/19% of 200, or 19% of 200%/);
  for(const input of ['20% of 200','0.04% of 50 USD','20 percent of this year’s revenue'])
    assert.equal(tools.voiceClarification(input),undefined);
});

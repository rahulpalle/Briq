const test=require('node:test');
const assert=require('node:assert/strict');
const {prose,lookup,calculation,repeatedCalculation}=require('../src/features/scout/scout-format.js');
const math=require('../src/features/scout/scout-math.js');


test('short sourced answers separate parallel figures while retaining dates and qualifications',()=>{
  const text='Northwind had a **€3.6 billion market cap** and an estimated **€4.2 billion enterprise value** at its June 3, 2025 close of **€18 per share**. That’s about **2.5× trailing 12-month revenue** through March 2025. All figures are in EUR.\n\nBased on the last reported share count.';
  const display=lookup(text);
  assert.equal(display,[
    'Northwind had a **€3.6 billion market cap** at its June 3, 2025 close.',
    '- Closing share price · €18\n- Estimated enterprise value · €4.2 billion\n- Trailing 12-month revenue multiple · about 2.5× through March 2025',
    'Based on the last reported share count. All figures are in EUR.'
  ].join('\n\n'));
  assert.equal(lookup(display),display);
  const rates='A team of 20 pays **$800 a year**. The fee is $40 per seat. Renewals cost $45 per seat. Excluding taxes, that is $900 next year.';
  assert.equal(lookup(rates),'A team of 20 pays **$800 a year**.\n\n- The fee is $40 per seat.\n- Renewals cost $45 per seat.\n\nExcluding taxes, that is $900 next year.');
  for(const src of [text.replace('had','did not have'),rates+' [Guide](https://example.com)',JSON.stringify({rates}),'> '+rates,
    'It costs $12. Tax is $1.',rates+' \\(x^2\\)',rates+'\n\n- Note: terms vary.'])assert.equal(lookup(src),src);
});

test('short word problems keep the result, assumptions, units and each original calculation intact',()=>{
  const lead='The increase is **135 jobs per hour**, assuming 5,400 jobs before the surge.';
  const steps=['Throughput falls to 900 jobs per hour.', 'The 15% surge raises the total to 6,210 jobs.',
    'That takes \\(1{,}035 - 900 = 135\\) extra jobs per hour.'];
  const answer=lead+'\n\n'+steps.join(' ');
  const list=lead+'\n\n- '+steps.join('\n- ');
  assert.equal(calculation(answer),list);
  assert.equal(calculation(list),list);
  const money='The cost is **$10.50**.\n\nThe order weighs 2.5 kg. Add 0.5 kg. That costs \\(3 \\times \\$3.50 = \\$10.50\\).';
  assert.equal(calculation(money),money.replace('\n\n','\n\n- ').replaceAll('kg. ','kg.\n- '));
  for(const prompt of ['No bullet points','Explain in a paragraph','Use prose','Do not use bullets.'])
    assert.equal(calculation(answer,prompt),answer);
  for(const source of [answer.replace(' = 135',''),answer.replace('15%','fifteen percent').replace('6,210','many'),
    answer+'\n\nAn alternative interpretation gives zero.',answer.replace('900','[900](https://example.org)'),
    answer.replace('900','\x60900\x60'),'> '+answer,answer.replace('900','900\n'),money.replace('**$10.50**','$10.50')])
    assert.equal(calculation(source),source);
});

test('word problems normalize supplied labels, units and equivalent display math across replies',()=>{
  const lead='The order needs **18 units**.';
  const expected=lead+'\n\n- **Stock** · \\(3 × 8 = 24\\) units\n- **Remaining** · \\(24 − 6 = 18\\) units';
  for(const body of ['Stock: 3 × 8 = 24 units\nRemaining: 24 − 6 = 18 units',
      '**Stock:** 3 × 8 = 24 units\n**Remaining**: 24 − 6 = 18 units',
      'Stock — 3 × 8 = 24 units\nRemaining — 24 − 6 = 18 units',
      '1. Stock: 3 × 8 = 24 units\n2. Remaining: 24 − 6 = 18 units',
      '**Stock**\n\\[\n3 × 8 = 24\n\\] units\n**Remaining**\n$$24 − 6 = 18$$ units',
      '- **Stock** · \\(3 × 8 = 24\\) units\n- **Remaining** · \\(24 − 6 = 18\\) units']){
    const answer=lead+'\n\n'+body;
    assert.equal(calculation(answer,'How many units are left?'),expected);
    assert.equal(calculation(answer,'What if the order changes?'),expected);
    for(const prompt of ['Use a numbered list','Explain step-by-step','Just the answer','No bullets','One sentence.'])
      assert.equal(calculation(answer,prompt),answer);
  }
  const units='The train travels 108 km in 3 hours.\n\n- **Speed** · 96 km ÷ 2 h = 48 km/h\n- **Distance** · 36 km/h × 3 h = 108 km';
  const unitsView=calculation(units);
  assert.ok(unitsView.startsWith('The train travels **108 km** in 3 hours.'));
  assert.ok(unitsView.includes('36\\,\\text{km/h} × 3\\,\\text{h} = 108\\) km'));
  assert.equal(calculation(unitsView),unitsView);
  for(const phrase of ['108.2 km','2108 km','108 km or 108 km','108 km/h instead','-108 km']){
    const displayed=calculation(units.replace('108 km in 3 hours',phrase));
    assert.equal(displayed.split('\n')[0],'The train travels '+phrase+'.');
  }
  const decimals='Revenue: 5 × $22.50 = $112.50\nDiscount: $112.50 × 10% = $11.25';
  assert.equal(calculation(decimals),'- **Revenue** · \\(5 × $22.50 = $112.50\\)\n- **Discount** · \\($112.50 × 10% = $11.25\\)');
  const batch='The output is 45 items.\n\n- Starting quantity = 18 items\n- Additional items = 27 items\n- Total = 18 + 27 = 45 items';
  assert.equal(calculation(batch),'The output is **45 items**.\n\n- **Starting quantity** · 18 items\n- **Additional items** · 27 items\n- **Total** · \\(18 + 27 = 45\\) items');
  const sale='You pay $126.00.\n\n- **Sale** · $160 - $40.00 = $120.00\n- **Total** · $120.00 + $6.00 = $126.00';
  assert.ok(calculation(sale).startsWith('You pay **$126.00**.'));
  assert.equal(math.formulas(calculation(sale)).length,2);
  const dense='Total: 3 × 8 = 24 units. Remaining: 24 − 6 = 18 units.';
  assert.equal(calculation(lead+' '+dense),lead+'\n\n- **Total** · \\(3 × 8 = 24\\) units.\n- **Remaining** · \\(24 − 6 = 18\\) units.');
  const plain='At 3 bins of 8 you have 24 units. Removing 6 leaves 18 units.';
  assert.equal(calculation(lead+' '+plain,'How many units?'),lead+'\n\n- '+plain.replace('. ','.\n- '));
  assert.equal(calculation(lead+' '+plain,'Summarize this.'),lead+' '+plain);
  const long=lead+'\n\n'+Array.from({length:64},(_,i)=>'Batch '+i+': 24 − 6 = 18 units').join('\n');
  assert.equal(calculation(long).match(/^- /gm).length,64);
  for(const input of [lead+'\n\n- Main cost: $12\n- Tax: $3', '3. '+decimals,
    '1. Budget: 3 × 8 = 24 units\n3. Cost: 24 − 6 = 18 units',lead+'\n\n'+decimals+'\nAssuming no changes.',
    'ID: 2026-12-27\nPO: 12345', 'a = 5\nb = 8', 'Name | Cost\n---|---\n'+decimals])
    assert.equal(calculation(input),input);
});

test('only a repeated arithmetic result can start closed and the user can always request steps',()=>{
  const math='\\(7^2 \\times 2{,}800\\) is **137,200**.\n\n\\(7^2\\) means “7 squared”: \\(7 \\times 7 = 49\\). Then \\(49 \\times 2{,}800 = 137{,}200\\).';
  const question='7² what is this time 2800noirno';
  assert.equal(repeatedCalculation(math,question),true);
  assert.equal(repeatedCalculation('8 × 12 = **96**.\n\n8 × 12 = 96.', '8 times 12'),true);
  for(const prompt of ['','show your work','Explain this','Why is that?','How do I do it?', 'step by step'])assert.equal(repeatedCalculation(math,prompt),false);
  for(const text of [math.replace('137,200','137,201'),math.replace('Then','Assuming a fixed price, then'),
      math+'\n\nMore context.',math.replace('Then','注意'),math.replace('137,200','137,200 kg')])assert.equal(repeatedCalculation(text,question),false);
});

test('standalone answer dividers become one paragraph break, preserving markdown data and code',()=>{
  for(const gap of ['\n---\n','\n\n---\n\n','\n  ----  \n---\n']){
    const text='The answer is 42.'+gap+'Six groups of seven.';
    assert.equal(math.answerText(text),'The answer is 42.\n\nSix groups of seven.');
    assert.equal(math.speech(text),math.answerText(text));
  }
  for(const text of ['-7 - 3 = -10','A---B','\x60---\x60','---','A | B\n---|---\n1 | 2',
    '    ---\n    more code','\\[\nx\n---\ny\n\\]','~~~yaml\n---\nx: 1\n~~~','\x60\x60\x60\n---\nunfinished']){
    assert.equal(math.answerText(text),text);
  }
  assert.equal(math.answerText('Done.\n---\n~~~yaml\n---\nx: 1\n~~~'),'Done.\n\n~~~yaml\n---\nx: 1\n~~~');
});

test('dense answers get only whitespace changes at sentence boundaries',()=>{
  for(const count of [1,6,45,180]){
    const input=Array.from({length:count},(_,i)=>
      'Part '+(i+1)+' includes **$19.95** and a [reference](https://example.com/path?q=123.45). Dr. Reed compared the results with those for the U.S. team.').join(' ');
    const formatted=prose(input);
    if(count===1)assert.equal(formatted,input);
    else assert.ok(formatted.includes('\n\n'));
    assert.equal(formatted.replaceAll('\n\n',' '),input);
    assert.doesNotMatch(formatted,/Dr\.\n|U\.S\.\n|\d\.\n/);
  }
  const multilingual='これは第一の文章です。これは第二の文章です。'.repeat(50);
  assert.equal(prose(multilingual).replaceAll('\n\n',''),multilingual);
  assert.ok(prose(multilingual).includes('\n\n'));
});
test('keep literals, equations, code, tables and structured responses intact',()=>{
  const paragraph='Keep these sentences together. This is a direct quote. '.repeat(16);
  for(const value of ['\x60'+paragraph+'\x60','\x60\x60\x60text\n'+paragraph+'\n\x60\x60\x60',JSON.stringify({text:paragraph}),
    '| Left | Right |\n| --- | --- |\n| Value | '+paragraph+' |','\\(\\text{'+paragraph+'}\\)','<data>'+paragraph+'</data>',
    '**'+paragraph+'**','- '+paragraph,'> '+paragraph]){
    assert.equal(prose(value),value);
  }
});
test('speech and Markdown line detection cover equations beyond the preview scan limit',()=>{
  const input=Array.from({length:140},(_,i)=>'\\[\nx_'+i+'=1\n+ 2\n\\]').join('\n');
  assert.equal(math.lines(input).length,140);
  assert.equal(math.lines(input).join('\n'),input);
  const speech=math.speech(input);
  assert.equal(speech.match(/plus/g).length,140);
  assert.doesNotMatch(speech,/[\\{}]/);
});

test('plain output is intentional and structured literals are left intact',()=>{
  const {literal,exact}=require('../src/features/scout/scout-format.js');
  for(const text of ['{"x":"2**3**4","y":"# title"}','\n[1,2,3]\n'])assert(literal(text));
  for(const text of ['[x] finished','[Open](https://example.org)','{not a JSON object}'])assert(!literal(text));
  for(const text of ['Return this as JSON only.','Respond with plain text.','Copy it verbatim.','No Markdown.','CSV only'])assert(exact(text),text);
  for(const text of ['Explain plain text.','Explain what JSON only means.','Compare CSV and XML.','Do not use plain text.'])assert(!exact(text),text);
});
test('fences, partial input and long tables have consistent boundaries',()=>{
  const {fenced,readTable}=require('../src/features/scout/scout-format.js');
  assert.deepEqual(fenced(['~~~~js','~~~','x ** 2','~~~~','tail'],0),{language:'js',source:'~~~\nx ** 2',end:3});
  assert.equal(fenced(['~~~html','<h1>x</h1>'],0).source,'<h1>x</h1>');
  const rows=['Label | Count',':--- | ---:',...Array.from({length:300},(_,i)=>'x\\|y | '+i)];
  assert.deepEqual(readTable(rows,0).rows[299],['x|y','299']);
  assert.equal(readTable([...rows,'z | 301'],0),undefined);
  assert.equal(readTable(['x | y','---','a | b'],0),undefined);
});

test('compact comparison rows, numeric alignment and unknowns survive the shared parser',()=>{
  const {readTable,numericColumns}=require('../src/features/scout/scout-format.js');
  const lines=['| Plan | Storage | Cost | Owner |','|-|:-:|-:|-|','| Team | 120 GB | $1,296 | Mira |','| Pro | 400 GB | Unknown | Devin |'];
  const {rows,header}=readTable(lines,0);
  assert.deepEqual(rows,[['Team','120 GB','$1,296','Mira'],['Pro','400 GB','Unknown','Devin']]);
  assert.deepEqual(numericColumns(header,rows),[false,true,true,false]);
  assert.deepEqual(numericColumns(['Provider','Projects'],[['A','12'],['B','Unlimited']]),[false,true]);
  const {summaryRow}=require('../src/features/scout/scout-format.js');
  assert.ok(summaryRow(['Savings','$36','$432']));
  assert.ok(!summaryRow(['Savings','Unavailable']));
  assert.equal(readTable(['A | B','- | text','1 | 2'],0),undefined);
  assert.equal(readTable(['foo | bar'],1),undefined);
});

test('very long incomplete markup renders unchanged',()=>{
  const {inline}=require('../src/features/scout/scout-format.js');
  for(const input of ['**x '.repeat(25000),'[a'.repeat(50000),'__z '.repeat(25000)]){
    const parts=[];
    inline({append:s=>parts.push(s)},input);
    assert.equal(parts.join(''),input);
  }
});

test('emphasis in speech follows the text renderer and preserves code, arithmetic and data',()=>{
  assert.equal(math.speech('**Read the _full_ report** by __Friday__. 这是**重点**。'),
    'Read the full report by Friday. 这是重点。');
  for(const value of ['\x60**literal**\x60','2**3**4', 'user_name_1', '{"x":"**raw** x^2"}']){
    assert.equal(math.speech(value),value);
  }
});

test('pipes in code, absolute values and URLs leave the table shape intact',()=>{
  const {readTable}=require('../src/features/scout/scout-format.js');
  const cells=['\x60a | b\x60','\x60\x60 a | \x60b\x60 \x60\x60','\\(|x|\\)','$|x|$','[Docs](https://example.org/?a=1|2)','**A** and **B**'];
  const table=readTable(['Expression | Value',':---|---:',...cells.map(s=>'| '+s+' | 9 |')],0);
  assert.deepEqual(table.rows,cells.map(s=>[s,'9']));
  for(const next of ['$ 20','$(500)','$|x|$']){
    const row=readTable(['Plan | Price | Adjustment','---|---|---','A | $15 | '+next],0);
    assert.deepEqual(row.rows,[['A','$15',next]]);
  }
});

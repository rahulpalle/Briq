const assert=require('node:assert/strict');
const test=require('node:test');
const math=require('../src/features/scout/scout-math.js');

test('math ranges preserve source text and turn arithmetic fractions into stacked fractions',()=>{
  const source='Crew B needs **8 days**. \\(4/12=1/3\\), \\(4/18=2/9\\).\n\\[\n(4/9)\\div(1/18)=8\n\\]';
  const matches=math.formulas(source);
  assert.deepEqual(matches.map(m=>m.block),[false,false,true]);
  assert.equal(matches[0].tex,'\\frac{4}{12}=\\frac{1}{3}');
  assert.equal(source.slice(matches[1].start,matches[1].end),'\\(4/18=2/9\\)');
  assert.equal(matches[2].tex,'(\\frac{4}{9})\\div(\\frac{1}{18})=8');
  assert.match(math.speech(source),/4 over 9\) divided by \(1 over 18\) equals 8/);
});
test('ordinary powers, explicit half powers, roots and display equations',()=>{
  assert.deepEqual(math.formulas('x^2, x^1/2, x^(1/2), x^{1/2}, y^12, sqrt(36)').map(m=>m.tex),
    ['x^2','\\sqrt{x}','\\sqrt{x}','\\sqrt{x}','y^{12}','\\sqrt{36}']);
  assert.equal(math.formulas('(9-r)^2 + (2-r)^2 = r^2')[0].block,true);
  assert.equal(math.speech('The answer is **5 units**. $x^2$ and $$r=11\\pm\\sqrt{36}$$.'),
    'The answer is 5 units. x squared and r equals 11 plus or minus square root of (36).');
  assert.equal(math.speech('\\(\\frac{x^{2}}{\\sqrt{3}}\\)').includes('over'),true);
});
test('code, prose, links, file paths, dates, dollar amounts and escaped dollars stay literal',()=>{
  const text='See \x60x^2\x60 and [help](https://example.org/x^2) on 1/2/2026. $25.50 for A and $100 for B. \\$5. /tmp/x^2\n\x60\x60\x60js\nconst x = 2^3;\n\x60\x60\x60';
  assert.deepEqual(math.formulas(text),[]);
  assert.equal(math.speech(text),text);
  assert.equal(math.formulas(text+'\n\\(x_i*y_i\\)').length,1);
});
test('currency and percentages stay inside equations, and outside prices and code stay plain',()=>{
  const equation=String.raw`\[
  \mathrm{EV}=\frac{12}{1.098125}
  + \frac{12.96}{1.098125^2}
  + \frac{13.7376+207.7024}{1.098125^3}
  \approx\mathbf{\$188.90\,\text{million}}
\]`;
  const before='From $12.96M to $13.7376M, not \\$0. Keep \x60\\$5\x60.';
  const source=before+'\n'+equation+'\nNext step.';
  const items=math.formulas(source);
  assert.equal(items.length,1);
  assert.equal(items[0].block,true);
  assert.equal(source.slice(items[0].start,items[0].end),equation);
  assert.deepEqual(math.lines(source),[before,equation,'Next step.']);
  assert.match(math.speech(source),/approximately \$188\.90 million/);
  assert.doesNotMatch(math.speech(equation),/mathbf|frac|text|[\\{}]/);
  for(const value of ['\\(x=\\$7\\)','$$x=\\$7$$','$x=\\$7$','\\[x=$7\\]'])
    assert.deepEqual(math.formulas(value).map(m=>m.tex),['x=\\$7']);
  assert.equal(math.formulas('\\[7.5%(1-0.25)=5.625\\%\\]')[0].tex,'7.5\\%(1-0.25)=5.625\\%');
  assert.deepEqual(math.formulas('\\$7 or \\$9. \\$ and $12.99.'),[]);
  assert.equal(math.formulas('$1 + 2$')[0].tex,'1 + 2');
});
test('streaming math hides unfinished commands and a completed expression comes back intact',()=>{
  assert.equal(math.preview('Answer \\[\\frac{x}'),'Answer …');
  assert.equal(math.preview('Answer \\[x^2\\]'),'Answer \\[x^2\\]');
  assert.equal(math.preview('$$x^2'),'…');
  assert.equal(math.preview('Pay $5 now.'),'Pay $5 now.');
});
test('speech names bounds and roots and preserves matrix rows',()=>{
  assert.equal(math.speech('\\(\\sqrt[3]{8}=2\\)'),'cube root of (8) equals 2');
  assert.equal(math.speech('\\(\\sum_{i=1}^n i\\)'),'sum from i equals 1 to n of i');
  assert.equal(math.speech('\\(\\int_0^1 x^2\\,dx=\\frac13\\)'),'integral from 0 to 1 of x squared dx equals 1 over 3');
  assert.equal(math.speech('\\(\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}\\)'),'matrix row 1, 1, 2. row 2, 3, 4.');
});
test('render work is bounded per reply',()=>{
  assert.equal(math.formulas('a^2 '.repeat(1000)).length,96);
  assert.equal(math.formulas(' '.repeat(20000)+'é').length,0);
});

test('composer converts supported notation and protects literal source',()=>{
  assert.equal(math.compose('Use \\(g=9.8\\text{ m/s}^2\\) and \\(\\mu_k=0.2\\).'),'Use g=9.8 m/s² and μₖ=0.2.');
  assert.equal(math.compose('9.8 m/s^2, \\mu_k = 0.20, \\theta = 30^\\circ.'),'9.8 m/s², μₖ = 0.20, θ = 30°.');
  assert.equal(math.compose('x^2.5'),'x^2.5');
  assert.equal(math.compose('E=mc^2'),'E=mc²');
  assert.equal(math.compose('x^2 and y^1/2'),'x² and √(y)');
  for(const raw of ['code: \x60x^2\x60','\x60\x60\x60js\nx^2\n\x60\x60\x60','https://example.org/x^2','\\(x^2','\\(\\unknown{x}\\)','Write LaTeX \\(x^2\\)','Costs $2 and $3','2027/1/1','const x = a^2;'])
    assert.equal(math.compose(raw),raw);
});

test('read-aloud keeps exponent operators between numbers and removes real emphasis',()=>{
  assert.equal(math.speech('Evaluate 2**3**4. Check **both** powers.'),'Evaluate 2**3**4. Check both powers.');
});

test('literal code never hides later streaming text or changes the composer payload',()=>{
  for(const sample of ['Use \x60\\[\x60 then continue.', 'Write \x60\x60 x^2 + \x60a\x60 \x60\x60 as given.',
    '~~~tex\n\\[x^2\n~~~\nNext paragraph.', 'Use https://example.org/$$ then continue.']){
    assert.equal(math.preview(sample),sample);
    assert.equal(math.compose(sample),sample);
    assert.deepEqual(math.formulas(sample),[]);
    assert.equal(math.preview(sample+' and \\[x='),sample+' and …');
  }
  for(const data of ['{"x":"x^2"}','[\n {"x":"x^2"}\n]','{"x":"x^2'])
    assert.equal(math.compose('Return JSON only:\n'+data),'Return JSON only:\n'+data);
  for(const paste of ['Return this CSV:\nname,title\nexample,x^2','Review:\nconst x = a^2;\nconsole.log(x^2);'])
    assert.equal(math.compose(paste),paste);
  assert.equal(math.compose('let \\(x^2\\) represent area'),'let x² represent area');
  assert.equal(math.formulas('y = x^2.5')[0].tex,'y = x^{2.5}');
});

test('live speech uses the comparison takeaway and read aloud retains header-value pairs',()=>{
  const table='Plan | Monthly\n--- | ---:\nNorth | $9\nWest | $15';
  const source='North saves **$6 a month**.\n\n'+table;
  assert.equal(math.speech(source,{live:true}),'North saves $6 a month.');
  for(const spoken of [math.speech(source),math.speech(table,{live:true})]){
    assert.match(spoken,/Plan North, Monthly \$9/);
    assert.match(spoken,/Plan West, Monthly \$15/);
    assert.doesNotMatch(spoken,/[|]|---/);
  }
  assert.match(math.speech('North is cheaper.\n\n'+table+'\nSavings | $6',{live:true}),/Savings, Monthly \$6/);
  assert.equal(math.speech(source+'\nSavings | $6',{live:true}),'North saves $6 a month.');
  const code='~~~text\n'+table+'\n~~~';
  assert.equal(math.speech(code),code);
});

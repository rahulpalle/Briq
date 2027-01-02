const test=require('node:test');
const assert=require('node:assert/strict');
const {prose}=require('../src/features/scout/scout-format.js');
const math=require('../src/features/scout/scout-math.js');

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

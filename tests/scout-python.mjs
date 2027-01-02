import test from 'node:test';
import assert from 'node:assert/strict';
import {literalPythonAvailable,literalPython} from '../server/scout/local-reasoning.mjs';

const ask=source=>literalPython('What is the Python return value? Give only the repr.\n'+source);
test('local Python value checks use bounded syntax and native text representations',
    {skip:!literalPythonAvailable},async()=>{
  for(const [program,answer] of [
    ["def grow(items):\n    items.append('Done')\n    return items[::-1]\ngrow(['Hello'])","['Done', 'Hello']"],
    ["def titles(items):\n    return [x.strip().title() for x in items if x]\ntitles([' alpha ', '', 'beta'])","['Alpha', 'Beta']"],
    ["def tally(n):\n    acc=0\n    for i in range(n):\n        acc+=i*i\n    return acc\ntally(6)",'55'],
    ["def trim(s):\n    return s.lower().replace('a', 'z')\ntrim('Abba')","'zbbz'"],
    ["def merge(a,b):\n    for k,v in b.items():\n        a[k]=v\n    return a\nmerge({}, {'x': 2})","{'x': 2}"]
  ])assert.equal(await ask(program),answer,program);
});
test('unsupported calls, excessive work, malformed definitions and side effects abstain',async()=>{
  for(const body of ['while True:\n        pass', 'while True:\n        a+=1',
    'return a.__class__','return globals()', 'import math\n    return math.pi',
    'return "a" * 100000000', 'return [1] * 100000000',
    'return 2 ** 5000000','return "test".format(4)','return f(a-1)',
    'a=[]\n    a.append(a)\n    return a','return open("log")'])
    assert.equal(await ask('def f(a):\n    '+body+'\nf(2)'),undefined,body);
  assert.equal(await literalPython('Explain this Python:\ndef f(): return 2\nf()'),undefined);
  assert.equal(await literalPython('What will this Python function return? Explain.\ndef f(): return 2\nf()'),undefined);
  assert.equal(await literalPython('What does this function print?\ndef f(): return 2\nf()'),undefined);
  assert.equal(await ask('def f(): return 2\nf()\nf()'),undefined);
});
test('bounded joins, padding, constants, formatting and in-place collection behavior',
    {skip:!literalPythonAvailable},async()=>{
  const run=(body,value='[2, 4]')=>ask('def transform(x):\n    '+body+'\ntransform('+value+')');
  assert.equal(await run('return " ".join(reversed(x))',"['red','blue']"),"'blue red'");
  assert.equal(await run('return ".".join(map(str, x))'),"'2.4'");
  assert.equal(await run('return x.zfill(5)',"'-32'"),"'-0032'");
  assert.equal(await run('return x.title().center(5, "_")',"'owl'"),"'_Owl_'");
  assert.equal(await run('return [s.istitle() for s in x]',"['Blue','bird']"),'[True, False]');
  assert.equal(await run('return f"{x[0]!r} plus {x[1]} = {sum(x)}"'),"'2 plus 4 = 6'");
  assert.equal(await run('alias = x\n    x += (6, 8)\n    return alias'),'[2, 4, 6, 8]');
  assert.equal(await run('x += x\n    del x[1]\n    return x'),'[2, 2, 4]');
  assert.equal(await run('return x.popitem()',"{1: 'A', 2: 'B'}"),"(2, 'B')");
  assert.equal(await run('return {**x, 2: "c"}',"{1: 'a', 2: 'b'}"),"{1: 'a', 2: 'c'}");
  assert.equal(await ask('unit = "oz" * 2\ndef label(x): return x + unit\nlabel("5 ")'),"'5 ozoz'");
  const guard='try:\n        x.index(6)\n    except ValueError:\n        pass\n    return len(x)';
  assert.equal(await run(guard),'2');
  for(const expr of ['"g".ljust(99999999)','"p".zfill(9999999)','f"{x:500000}"',
    '"".join(map(open, x))','x.__class__']){
    const body=guard.replace('x.index(6)',expr);
    assert.equal(await run(body),undefined);
  }
  assert.equal(await ask('x = 7\ndef foo():\n    x += 1\n    return x\nfoo()'),undefined);
  assert.equal(await ask('x = open("file")\ndef foo(): return 1\nfoo()'),undefined);
  assert.equal(await run('x += [x]\n    return x'),undefined);
  assert.equal(await run('x += range(257)\n    return x'),undefined);
  assert.equal(await run(guard.replace('ValueError','Exception')),undefined);
});

test('single expression answers stay inside the bounded literal interpreter',
    {skip:!literalPythonAvailable},async()=>{
  const expr=s=>literalPython('Python repr of '+s);
  assert.equal(await expr('"alphabet"[2::2]'),"'pae'");
  assert.equal(await expr('sum(n * n for n in range(5) if n > 1)'),'29');
  assert.equal(await expr('list(dict.fromkeys([4, 7, 4, 9]))'),'[4, 7, 9]');
  assert.equal(await expr('";".join(["a","b"])'),undefined);
  for(const x of ['open("abc")','dict.fromkeys(range(10**10))','sum(x for x in range(300))',
     'str.__class__','1;print("hi")','1\n2','"test".encode()','sum(x.pop() for x in [[1]])'])
    assert.equal(await expr(x),undefined,x);
});
test('bounded sorts, projections, decimal detection and shadowed names',
    {skip:!literalPythonAvailable},async()=>{
  const run=(body,args='values',values="[31, 5, 21, 4]")=>ask('def order('+args+'):\n    '+body+'\norder('+values+')');
  assert.equal(await run('values.sort(reverse=True)\n    return values'), '[31, 21, 5, 4]');
  assert.equal(await run('return sorted(values, key=lambda v: len(str(v)))'), '[5, 4, 31, 21]');
  assert.equal(await run('return sorted(values.items(), key=lambda p: p[1], reverse=True)',
    'values',"{'red': 4, 'blue': 8}"),"[('blue', 8), ('red', 4)]");
  assert.equal(await run('return [c.isdecimal() for c in values]', 'values', "'٦½x7'"),'[True, False, False, True]');
  assert.equal(await run('list.pop()\n    return list','list'),'[31, 5, 21]');
  for(const bad of ['key=lambda x: x.pop()', 'key=lambda x: x.__class__', 'key=lambda x: 1+1',
    'key=lambda x: len(values)', 'key=lambda x: open(x)', 'key=lambda x,y: x',
    'reverse=True, reverse=True', 'reverse=values', 'key=lambda x: str(x), other=2'])
    assert.equal(await run('return sorted(values, '+bad+')'),undefined,bad);
  for(const name of ['sorted','list','range','str'])
    assert.equal(await run('return '+name+'([2])',name),undefined);
  assert.equal(await run('return sorted([7], key=lambda v: len(str(v)))','str'),undefined);
  assert.equal(await run('return dict.fromkeys([1])','dict'),undefined);
});

test('local numeric answers extract only an exact final equation for standalone stories',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  const {Readable}=await import('node:stream');
  const {EventEmitter}=await import('node:events');
  const story='A store had 40 boxes. A customer took 3. How many remain?';
  async function askModel(last,prompt=story){
    const req=Readable.from([Buffer.from(JSON.stringify({prompt}))]);
    req.method='POST';
    req.headers={'content-type':'application/json'};
    const handler=localReasoning(20486,'fixture',async()=>({
      ok:true,
      json:async()=>({choices:[{finish_reason:'stop',message:{content:'Calculation\n'+last}}]})
    }));
    return handler(req,new EventEmitter(),(status,data)=>{assert.equal(status,200);return data.text;});
  }
  for(const [line,value] of [
    ['Difference: 40 − 3 = 37','37'],['Total: 0.1 + 0.2 = 0.3','0.3'],
    ['Final answer: -5 × 4 = -20','-20'],['Quotient: 13 ÷ 4 = 3.25','3.25'],
    ['Result: 17 / 2 = 8.5.','8.5'],['\\(12 * 8 = 96\\)','96']
  ])assert.equal(await askModel(line),value);
  for(const line of ['Result: 40 - 3 = 36','Subtotal: 40 - 3 = 37','0 / 0 = 0',
    '1 / 3 = 0.333','2 + 5 = 7 = 7','1 + 2 = 3 miles','2 * 2 = 4 or 5',
    '1000000000000000 + 1 = 1000000000000000','2 + 2 = 4.000000000001'])
    assert.equal(await askModel(line),'Calculation\n'+line);
  const last='Difference: 40 - 3 = 37';
  assert.equal(await askModel(last,story+' Explain your work.'),'Calculation\n'+last);
});

test('a literal last print follows aliases and copies while unsupported output stays with reasoning',
    {skip:!literalPythonAvailable},async()=>{
  const printed=src=>literalPython('In Python, what does this print? Output only.\n'+src);
  for(const binding of ['a','a.copy()','a[:]','list(a)']){
    const src='a = [8, 9]\nb = '+binding+'\nb.append(10)\nprint(len(a))';
    assert.equal(await printed(src),binding==='a'?'3':'2',binding);
  }
  assert.equal(await printed('print("hello")'),'hello');
  assert.equal(await printed('n=8\nn+=3\nprint(n)'),'11');
  assert.equal(await printed('print(n)'),undefined);
  for(const src of ['print("x", "y")','print("x",end="")','print(3)\nprint(4)',
    'print = 3\nprint(4)','print(input())','import sys\nprint(sys.version)','print(1/0)',
    'print(list(range(99999)))','print(" spaced ")','a=evil()\nprint(2)']){
    assert.equal(await printed(src),undefined,src);
  }
  assert.equal(await literalPython('In Python, what does this print? Explain.\nprint(5)'),undefined);
});

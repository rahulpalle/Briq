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

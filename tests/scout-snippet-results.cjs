// Use the shipped QuickJS bundle. No test source is evaluated by Node.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort}=require('node:worker_threads');

if(!isMainThread){
  global.self={postMessage:m=>parentPort.postMessage(m)};
  require('../vendor/scout/worker.js');
  parentPort.once('message',data=>self.onmessage({data}));
  return;
}

function check(source,cases){
  const worker=new Worker(__filename);
  return new Promise((resolve,reject)=>{
    worker.on('error',reject);
    worker.once('message',resolve);
    worker.postMessage({source,entry:'check',cases});
  }).finally(()=>worker.terminate());
}

test('structured output compares exact fields and ordered arrays, preserving primitive values',async()=>{
  const report=await check('function check(flag){return flag?{b:[2,{active:true}],a:null}:false}',[
    {args:[true],expected:{a:null,b:[2,{active:true}]}},
    {args:[true],expected:{a:null,b:[{active:true},2]}},
    {args:[true],expected:{b:[2,{active:true}]}},
    {args:[true],expected:{a:null,b:[2,{active:false}]}},
    {args:[false],expected:false},
    {args:[false],expected:0}
  ]);
  assert.deepEqual(report.results?.map(r=>r.pass),[true,false,false,false,true,false],JSON.stringify(report));
  assert.equal(report.passed,2);
});

test('unsupported results fail individually and never silently become JSON null',async()=>{
  const report=await check('function check(i){ switch(i){'+
    'case 0:return {get a(){return 1}};case 1:return [Infinity];case 2:return [undefined];'+
    'case 3:return Array(1);case 4:const x={};x.x=x;return x;case 5:return new Date(0);'+
    'case 6:return {toJSON(){return null}};case 7:return Array(300).fill(1);'+
    'case 8:return "x".repeat(401);case 9:return null;}}',
    Array.from({length:10},(_,i)=>({args:[i],expected:null})));
  assert.equal(report.passed,1,JSON.stringify(report));
  assert.ok(report.results.slice(0,9).every(r=>!r.pass && r.error));
  assert.deepEqual(report.results.at(-1),{pass:true,actual:null});
});

const test=require('node:test'),assert=require('node:assert/strict');
const {comparison,score}=require('./scout-rematch.cjs');
const ref=require('../docs/scout-helm-matched.json');
const hash=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
test('80 percent, a fifth-place tie and a clear fifth place are distinct',()=>{
  assert(!comparison(1360,ref).over80);
  assert(comparison(1361,ref).over80);
  const tie=comparison(1469,ref);
  assert.equal(tie.rank,5);
  assert.equal(tie.ties,1);
  assert(!tie.clearTopFive);
  assert(comparison(1470,ref).clearTopFive);
  assert(!comparison(1699,ref).perfect);
});
test('match each attempt to the question, modality and exact target, including errors',()=>{
  const items=Array.from({length:1700},(_,i)=>({input:'q'+i,target:'(A)'}));
  const attempts=items.flatMap(({input},i)=>['voice','text'].map(mode=>({
    mode,i,name:'rematch',pass:true,question:hash(input),answer:hash('(a)'),elapsed:3,requests:[],statuses:[]
  })));
  Object.assign(attempts[0],{pass:false,error:'timeout'});
  Object.assign(attempts[3],{pass:false,answer:hash('(d)')});
  const result=score(items,attempts);
  assert.equal(result.pairs.both,1698);
  assert.equal(result.rank.voice.errors,1);
  assert.equal(result.rank.text.correct,1699);
  assert.throws(()=>score(items,attempts.slice(1)));
  for(const patch of [{pass:true},{mode:'text'},{question:hash('unexpected')},{i:1.5}]){
    assert.throws(()=>score(items,[{...attempts[0],...patch},...attempts.slice(1)]));
  }
});
test('the local model profile binds to loopback and disables the model UI',async()=>{
  const {flags}=await import('../tools/scout-local.mjs');
  const args=flags('local.gguf',4444);
  assert.equal(args[args.indexOf('--host')+1],'127.0.0.1');
  assert(args.includes('--no-ui'));
  assert.equal(args[args.indexOf('--reasoning')+1],'off');
});

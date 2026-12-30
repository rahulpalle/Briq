// Exercise the actual chat composer and final-transcript call path without
// a connected model. Derive targets independently from the truth functions.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
function fixtures(){
  const out=[];
  const ops=[
    ['∧',(p,q)=>p&&q],['∨',(p,q)=>p||q],['→',(p,q)=>!p||q],['↔',(p,q)=>p===q]
  ];
  for(const [left,a] of ops)for(const [right,b] of ops)for(const negate of [true,false]){
    const expression='[P '+left+' '+(negate?'¬':'')+'Q] '+right+' (R ∨ P)';
    const assignments=Array.from({length:8},(_,i)=>[i<4,(i%4)<2,i%2===0]);
    const rows=assignments.map(([p,q,r])=>[b(a(p,negate?!q:q),r||p),q,r]);
    for(const arg of [true,false]){
      const positive=rows.some(([first,q,r])=>first&&q&&(arg?!r:r));
      const input='Use indirect truth tables to decide if '+(arg?'the argument is valid':'the set is consistent')+'.\n'+
        expression+'\nQ'+(arg?' / ':'\n')+'R\nOptions:\n'+
        (arg?'(A) Valid\n(B) Invalid':'(A) Consistent\n(B) Inconsistent');
      out.push({input,target:positive!==arg?'(A)':'(B)'});
    }
    const prompt='Construct a complete truth table for the following argument. Is it valid?\n'+expression+'\nQ / R';
    const validity=rows.some(([first,q,r])=>first&&q&&!r)?'Invalid.':'Valid.';
    out.push({input:prompt,validity,results:rows.map(([value])=>value?'T':'F')});
  }
  assert.equal(new Set(out.map(x=>x.input)).size,96);
  return out;
}
async function run(){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const cases=fixtures();
  const counts={text:0,voice:0};
  await browserTest(async open=>{
    for(let i=0;i<cases.length;i+=16)await open(async page=>{
      let requests=0;
      page.on('request',r=>{if(new URL(r.url()).pathname==='/api/assistant/reason')requests++;});
      for(const item of cases.slice(i,i+16))for(const mode of ['text','voice']){
        const value=await turn(page,item.input,mode==='voice');
        if(item.target)assert.equal(value,item.target,item.input);
        else{
          assert(value.startsWith(item.validity),item.input);
          const cells=value.split('\n').slice(4).map(row=>row.split('|')[4].trim());
          assert.deepEqual(cells,item.results,item.input);
        }
        counts[mode]++;
      }
      assert.equal(requests,0);
    });
  });
  console.log(JSON.stringify(counts));
}
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1});
module.exports={fixtures};

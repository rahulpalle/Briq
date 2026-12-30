// Independent generated data for the new built-in tools. Run every prompt
// through the composer and the final-transcript call session. No model or network.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
function fixtures(){
  const rows=[];
  const add=(group,input,value)=>rows.push({group,input,target:String(value)});
  for(let i=1;i<=64;i++){
    const k=i%7+2,x=i-32,b=i%5+1;
    add('algebra','Solve for y in '+k+'(y + '+b+') = y + ('+((k-1)*x+k*b)+')',x);
    const entries=[i,2*i+1,4*i+2];
    const table=entries.map((v,j)=>['Alex','Bo','Kit'][j]+', '+v).join('\n');
    add('tables','name, points\n'+table+'\nWhat is the total points?',7*i+3);
    const n=i%9+1;
    const codes=Array.from({length:n},(_,j)=>j%3?'Q':'_').concat(['R','T'],Array(Math.floor(i/9)).fill('R'));
    add('legends','Legend:\nR is a red bead\nQ is a green bead\nT is a green cone\n_ is an empty space\nHow many green beads are in '+codes.join(' ')+'?',n-Math.ceil(n/3));
    // Vary the labels independently from the coordinates.
    const h=i%3?i:i+1;
    const options=i%2?['square','rectangle']:['rectangle','square'];
    const result=h===i?'square':'rectangle';
    const prompt='Which shape does this SVG draw? <path d="M 0 0 L '+i+' 0 L '+i+' '+h+' L 0 '+h+' Z"/>';
    add('geometry',prompt+'\nOptions:\n(A) '+options[0]+'\n(B) '+options[1],options[0]===result?'(A)':'(B)');
  }
  return rows;
}
async function run(){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const rows=fixtures();
  assert.equal(new Set(rows.map(r=>r.input)).size,rows.length);
  const groups={};
  await browserTest(async open=>{
    for(let i=0;i<rows.length;i+=16)await open(async page=>{
      let requests=0;
      page.on('request',r=>{if(new URL(r.url()).pathname==='/api/assistant/reason')requests++;});
      for(const {group,input,target} of rows.slice(i,i+16)){
        const result=groups[group]??={pairs:0,text:0,voice:0,both:0};
        let ok=true;
        for(const mode of ['text','voice']){
          const answer=await turn(page,input,mode==='voice');
          if(answer===target)result[mode]++;
          else {ok=false;console.error(group,input,mode,target,answer);}
        }
        result.pairs++;
        if(ok)result.both++;
      }
      assert.equal(requests,0);
    });
  });
  console.log(JSON.stringify(groups,null,2));
  assert(Object.values(groups).every(s=>s.both===s.pairs));
}
module.exports={fixtures};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

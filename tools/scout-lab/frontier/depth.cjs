// Independently generated, multi-step skill diagnostics. Never a score on
// the named third-party tests. Reproduce a run by passing its saved seed.
const {randomInt}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {areas,digest}=require('./bank.cjs');
function depth(seed){
  assert(Number.isSafeInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const names=['Adil','Chen','Drew','Eli','Flo','Grace','Helen','Ivan','Jo','Kim','Lee','Mina','Nan','Ola','Paz','Remi'];
  const next=()=>names.splice(draw(names.length),1)[0],x=next(),y=next(),z=next();
  const a=10+draw(18),b=3+draw(5),c=2+draw(6),d=11+draw(17),n=100+draw(700),f=2+draw(7),flag=draw(2);
  const stock=Math.max(n,b*d+20);
  const cases=[
    ['All '+n+' guides hold a permit. No permit holders are minors. Some guides speak French. Does it follow that '+(flag?'some French speakers are adults':'all French speakers hold permits')+'? Assume everyone is either a minor or an adult. Reply yes or no.',flag?'yes':'no'],
    ['A quadratic rule maps 0 to '+c+', 1 to '+(1+b+c)+', and 2 to '+(4+2*b+c)+'. Find the output at '+a+'.',a*a+b*a+c],
    ['From '+a+' people, choose a chair and two interchangeable deputies. No one may take two roles. How many committees are possible?',a*(a-1)*(a-2)/2],
    ['A '+b+' kg cart moves right at '+d+' m/s. A constant '+(b*f)+' N net force acts rightward for '+c+' seconds. How far does the cart travel in meters?',d*c+f*c*c/2],
    ['Bulletin '+n+' replaces bulletin '+a+'. '+x+' edited '+a+', '+y+' wrote '+n+', and '+z+' signed both. A note proposes '+(n+1)+' but it was never released. Who wrote the current bulletin?',y],
    ['JavaScript runs let s = 0; for (let i = 1; i <= '+a+'; ++i) { if (i % '+b+' === 0) continue; s += i; } What is s at the end?',Array.from({length:a},(_,i)=>i+1).reduce((s,i)=>i%b?s+i:s,0)],
    ['An export contains '+n+' data rows and one header. Discard '+d+' data rows. Of the remaining rows, '+b+' distinct records occur '+c+' times each. The rest are unique. After deduplication, how many data rows remain?',n-d-b*(c-1)],
    ['Project '+n+' lists '+x+' as editor and '+y+' as reviewer. The owner of project '+(n+1)+' is '+z+'. Who owns project '+n+'? Reply unknown if unstated.','unknown'],
    ['Correct only verb agreement and preserve the punctuation in this sentence. Reply with the sentence alone. Each of the '+a+' vendors have sent a quote.','Each of the '+a+' vendors has sent a quote.'],
    ['The proposed budget of '+n+' dollars was cut by '+d+' dollars before approval. We paid '+b+' invoices of '+c+' dollars each. A separate '+f+' dollar invoice remains unpaid but committed. What amount is uncommitted?',n-d-b*c-f],
    ['Expenses above '+n+' dollars require two approvals. A '+(n+b)+' dollar order received one approval and an unsigned draft approval. Can payment proceed under that rule? Reply yes or no.','no'],
    ['An invoice has '+a+' items at $'+d+' each. A $'+c+' discount applies per item. Shipping costs $'+f+' once. The buyer already paid $'+b+'. What is the unpaid balance?',a*(d-c)+f-b],
    ['Eligible urgent tickets come before normal ones. Ties use the earliest timestamp. '+x+' is normal at 08:00. '+y+' is urgent at 09:'+a+' and '+z+' is urgent at 09:'+(a+1)+'. '+(flag?y:x)+' is blocked and ineligible. Who goes first?',flag?z:y],
    ['Returns are accepted through day '+a+' inclusive only for unopened items. This item is '+(flag?'unopened':'open')+' on day '+a+'. May it be returned? Reply yes or no.',flag?'yes':'no'],
    ['Use desk '+n+'. Actually change that to '+(n+d)+'. '+x+' asked whether desk '+(n+b)+' might work, but I declined. What is my final desk number?',n+d],
    ['We need '+a+' boxes. Wait, I meant '+b+' rooms with '+c+' boxes per room and '+f+' spare boxes total. We have '+(b-1)+' boxes already. How many more should we order?',b*c+f-b+1],
    ['Tenemos '+stock+' piezas. Enviamos '+b+' cajas con '+d+' piezas cada una. El cliente devuelve '+c+' piezas. ¿Cuántas piezas tenemos ahora?',stock-b*d+c],
    [x+' proposed '+a+' weeks. An amendment by '+y+' reduced this by '+b+' weeks. The amendment passed, then the amended motion passed. A later suggestion of '+n+' days was tabled indefinitely. How many weeks did the group approve?',a-b],
    [x+' read a proposal that '+y+' had written. '+z+' edited the proposal after review '+n+'. Who authored the original text?',y]
  ];
  assert.equal(cases.length,areas.length);
  return cases.map(([q,t],i)=>{
    const input=q+(i===8?'':i===16?' Responde solo con el número.':' Give only the answer without units or explanation.');
    return {i,seed,input,target:String(t),id:digest(input)};
  });
}
if(require.main===module){
  const [dir,...files]=process.argv.slice(2);
  const seen=new Set(files.flatMap(f=>JSON.parse(fs.readFileSync(f)).rows.map(r=>r.id)));
  for(let attempt=0;attempt<500;attempt++){
    const seed=randomInt(2**32),rows=depth(seed);
    if(rows.some(row=>seen.has(row.id)))continue;
    fs.mkdirSync(dir,{mode:0o700});
    fs.writeFileSync(path.join(dir,'prompts.json'),JSON.stringify({seed,rows}),{mode:0o600,flag:'wx'});
    process.exit(0);
  }
  throw Error('No disjoint set found');
}
module.exports={depth};

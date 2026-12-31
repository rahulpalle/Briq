// A second set of wordings changes operations, answer distributions and distractors.
// Keep this separate from the matched, single-template comparison.
const {randomInt}=require('node:crypto'),{digest,areas}=require('./bank.cjs');
const fs=require('node:fs'),assert=require('node:assert/strict');
function variation(seed){
  assert(Number.isSafeInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const n=32+draw(40),a=3+draw(5),b=9+draw(7),c=2+draw(6),k=draw(4)+2;
  const names=['Ava','Cole','Lee','John','Tina','Ben','Alice','Anne','Paul','Kim'];
  const take=()=>names.splice(draw(names.length),1)[0],x=take(),y=take(),z=take();
  const cases=[
    ['Every city editor checks citations. '+n+' interns are city editors. Must at least one intern check citations? Answer yes or no.','yes'],
    ['The meter is linear. It displays '+n+' at time 2 and '+(n+2*c)+' at time 4. What number will it display at time '+b+'?',n+(b-2)*c],
    ['From '+n+' trained guides we select one leader and a different deputy. How many distinct assignments are possible?',n*(n-1)],
    ['A moving object has initial speed '+b+' meters per second. It accelerates in the same direction at '+a+' meters per second squared for '+c+' seconds. What is its final speed?',b+a*c],
    ['An archive lists '+x+' as the author of volume '+n+' and '+z+' as its editor. The index calls volume '+n+' the sequel to a guide by '+y+'. Who edited the sequel?',z],
    ['An array slice should include both integer positions '+a+' and '+n+' and every position in between. How many elements should the slice contain?',n-a+1],
    ['A directory has '+n+' files. Each of '+a+' different files has one additional identical copy among those files. After removing just the duplicates, how many files are retained?',n-a],
    [z+' facilitated the review. The treasurer '+y+' arrived late. '+x+' took minutes. Who was treasurer?',y],
    ['Rewrite in passive voice and include the original actor. '+y+' approved the contract. Return just the revised sentence.','The contract was approved by '+y],
    ['The initial allocation was '+n+' hours. The signed plan replaces it with '+(n-b)+' hours. After '+a+' hours of work, how much time remains in hours?',n-b-a],
    ['A manager may approve invoices up to and including '+n+' euros. An invoice equals '+n+' euros. Is it within that limit? Answer yes or no.','yes'],
    ['A receipt has '+b+' units of a product at '+n+' dollars each. A discount of '+k+' dollars applies per unit. What is the total cost in dollars?',b*(n-k)],
    ['Tickets are processed in arrival order unless marked blocked. '+z+' arrived first but is blocked. '+y+' arrived second. '+x+' arrived last. Who should be served first?',y],
    ['Free refunds apply for '+n+' days including day '+n+'. It is day '+(n-c)+'. Does the customer qualify? Answer yes or no.','yes'],
    ['I reserved room '+n+'. Reception suggested '+(n+a)+' or '+(n+b)+' but neither change was accepted. What is the confirmed room number?',n],
    ['Book '+n+' chairs. Correction, reserve '+b+' chairs in each of '+a+' halls and one additional chair for the organizer. How many chairs should be reserved?',b*a+1],
    ['Hay '+n+' cajas. Llegan '+a+' cajas y se entregan '+c+'. ¿Cuántas cajas hay ahora?',n+a-c],
    [x+' proposed '+n+' days for delivery. '+y+' amended the proposal to '+b+' days. The vote rejected the amendment and adopted the original proposal. How many days were agreed?',n],
    [x+' submitted a pitch by '+y+'. The record credits '+z+' for a later revision. Whose pitch was submitted?',y]
  ];
  assert.equal(cases.length,areas.length);
  return cases.map(([q,t],i)=>{
    const input=q+(i===8?'':i===16?' Responde solo con el número.':' Give only the answer without units or explanation.');
    return {id:digest(input),seed,i,input,target:String(t)};
  });
}
if(require.main===module){
  const [file,value]=process.argv.slice(2),seed=value?Number(value):randomInt(2**32);
  fs.writeFileSync(file,JSON.stringify({seed,rows:variation(seed)}),{flag:'wx',mode:0o600});
  console.log(seed);
}
module.exports={variation};

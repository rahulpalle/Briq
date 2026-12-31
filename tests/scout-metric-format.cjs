// Strict, offline browser checks. The expected display is computed from integer
// inputs before constructing the question, never from the assistant's reply.
const assert=require('node:assert/strict');
const {createHash,randomInt}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {run}=require('./scout-count-transfer.cjs');

function fixed(a,b,places){
  const scale=10**places;
  const scaled=Math.abs(a)*scale;
  assert(Number.isSafeInteger(scaled)&&Number.isSafeInteger(b)&&b>0);
  const remainder=scaled%b;
  const rounded=(scaled-remainder)/b+Number(2*remainder>=b);
  const sign=a<0&&rounded?'-':'';
  const s=String(rounded).padStart(places+1,'0');
  return sign+(places?s.slice(0,-places)+'.'+s.slice(-places):s);
}
function generate(seed){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const items=[];
  const dollars=n=>'$'+fixed(n,100,2);
  const compact=(a,b)=>String(Number(fixed(a,b,2)));
  const words=['zero','one','two','three','four'];
  function add(group,input,target){items.push({group,input,target});}
  for(let i=0;i<20;i++){
    const seats=25+draw(9000),filled=draw(seats+1);
    const used=compact(100*filled,seats)+'%';
    add('control','Utilization for '+filled+' booked seats of '+seats+' available seats?',
      used+' utilization, with '+(seats-filled)+' unallocated.');
    const sales=draw(3500000),cost=draw(3500000);
    const profit=sales-cost;
    const short=i%2?' Just the answer.':' Reply with the result only.';
    add('concise','Calculate gross profit with '+dollars(sales)+' in revenue and '+dollars(cost)+' in COGS.'+short,
      (profit<0?'-':'')+(profit%100?dollars(Math.abs(profit)):'$'+Math.abs(profit)/100));
    const cash=1000+draw(9999999),burn=100+draw(999999);
    add('bare','What is the runway on '+dollars(cash)+' in cash with '+dollars(burn)+' monthly net burn?'+
      (i%2?' Number only.':' Return only the number, no units.'),compact(cash,burn));
    const places=draw(5),unit=places===1?' decimal place':' decimal places';
    const precision=(i%2?words[places]:places)+unit;
    const spend=500+draw(750000),ad=draw(5500000);
    const visits=2+draw(20000),leads=draw(visits+1);
    if(i%2){
      add('fixed','Compute ROAS with '+dollars(ad)+' attributed revenue and '+dollars(spend)+' ad spend. Return only the number to '+precision+'.',
        fixed(ad,spend,places));
    }else{
      add('fixed','Conversion rate for '+leads+' conversions from '+visits+' visits? Number only, rounded to '+precision+'.',
        fixed(100*leads,visits,places));
    }
    const customers=1+draw(600);
    if(i%2){
      add('symbol','What is the CAC for '+dollars(spend)+' in acquisition costs for '+customers+' new customers? Dollar amount only, to two decimal places.',
        '$'+fixed(spend,100*customers,2));
    }else{
      add('symbol','What is the gross margin on '+dollars(sales+1000)+' revenue and '+dollars(cost)+' COGS? Return the percentage only to '+precision+'.',
        fixed(100*(profit+1000),sales+1000,places)+'%');
    }
  }
  assert.equal(new Set(items.map(row=>row.input)).size,100);
  return items;
}
module.exports={generate};
if(require.main===module){
  const [destination,source]=process.argv.slice(2);
  const seed=source==='random'?randomInt(2**32):Number(source);
  const items=generate(seed);
  const hash=createHash('sha256').update(JSON.stringify(items)).digest('hex');
  fs.writeFileSync(path.join(destination,'manifest.json'),JSON.stringify({seed,hash}),{flag:'wx'});
  run(items,path.join(destination,'sample.jsonl')).catch(error=>{console.error(error);process.exitCode=1;});
}

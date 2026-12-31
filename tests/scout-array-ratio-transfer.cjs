// Generated references use explicit loops and bounded integer arithmetic, never
// a language model, the application calculator or code from the question.
const assert=require('node:assert/strict');
const {randomInt,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {run}=require('./scout-count-transfer.cjs');

function generate(seed){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const items=[];
  function code(group,source,expected,choice){
    let input='What is the result of this JavaScript expression?\n'+source,target=String(expected);
    if(choice){
      const index=draw(4);
      const options=[expected+2,expected-3,expected+1];
      options.splice(index,0,expected);
      const label=i=>'('+'ABCD'[i]+')';
      input+='\nOptions:\n'+options.map((value,i)=>label(i)+' '+value).join('\n');
      target=label(index);
    }
    items.push({group,input,target});
  }
  const money=n=>'$'+Math.floor(n/100)+'.'+String(n%100).padStart(2,'0');
  const ratio=(a,b)=>{
    // Round the magnitude at two places with ties away from zero.
    assert(Number.isSafeInteger(Math.abs(a)*200+b));
    const hundredths=Math.floor((Math.abs(a)*200+b)/(2*b));
    return (a<0&&hundredths?'-':'')+String(hundredths/100);
  };
  for(let i=0;i<20;i++){
    const a=Array.from({length:8+draw(9)},()=>draw(31)-15);
    const needle=a[2];
    a[a.length-2]=needle;
    const start=draw(2*a.length+5)-a.length-2;
    const from=start<0?a.length+start:start;
    let first=-1,last=-1;
    for(let k=0;k<a.length;k++){
      if(a[k]!==needle)continue;
      if(first<0&&k>=from)first=k;
      if(k<=from)last=k;
    }
    const source=JSON.stringify(a);
    code('forward',source+'.indexOf('+needle+', '+start+')',first,i%2);
    code('reverse',source+'.lastIndexOf('+needle+', '+start+')',last,!(i%2));
    const cutoff=a[3]+3;
    let found,ending;
    for(let k=0;k<a.length;k++)if(a[k]+k>=cutoff){
      if(found===undefined)found=a[k];
      ending=k;
    }
    const method=i%2?'find':'findLastIndex';
    code('predicate',source+'.'+method+'((value, i) => value + i >= '+cutoff+')',i%2?found:ending,i%4<2);
    const factor=1+draw(90),revenue=factor*20000;
    const gross=(i%2?-1:1)*((2*draw(4500)+1)*factor+(i%3?0:1));
    items.push({group:'margin',input:'Calculate gross margin with '+money(revenue)+' in revenue and '+money(revenue-gross)+' in COGS.',
      target:ratio(100*gross,revenue)+'% gross margin, before operating expenses.'});
    const scale=1+draw(200),count=scale*2;
    const cost=(2*draw(20000)+1)*scale+(i%3?0:-1);
    items.push({group:'acquisition',input:'What is the customer acquisition cost for '+money(cost)+' in marketing spend and '+count+' new customers?',
      target:money(Math.floor((cost+scale)/count))+' per new customer, using only the costs provided.'});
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

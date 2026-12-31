// Only generate code from bounded random integers. Derive references by
// independent loops and never evaluate a code string or pass the key to Scout.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {run}=require('./scout-count-transfer.cjs');

function generate(seed){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  const tasks=[],letters='ABCD';
  const positions=Array.from({length:100},(_,i)=>i%4);
  for(let i=positions.length-1;i>0;i--){
    const j=draw(i+1);
    [positions[i],positions[j]]=[positions[j],positions[i]];
  }
  function question(group,expression,answer,low,high){
    const target=positions[tasks.length];
    const values=new Set();
    while(values.size<3){
      const v=low+draw(high-low+1);
      if(v!==answer)values.add(v);
    }
    const alternatives=[...values];
    alternatives.splice(target,0,answer);
    const input='What does this JavaScript expression return?\n'+expression+'\nOptions:\n'+
      alternatives.map((v,i)=>'('+letters[i]+') '+v).join('\n');
    tasks.push({input,group,target:'('+letters[target]+')'});
  }
  for(let i=0;i<20;i++){
    const sample=()=>Array.from({length:6+draw(6)},()=>draw(25)-12);
    const plain=sample(),offset=draw(13)-6;
    let total=offset;
    for(const n of plain)total+=n;
    question('control',JSON.stringify(plain)+'.reduce((sum, n) => sum + n, '+offset+')',total,-48,48);

    const a=sample(),low=draw(10)-11,high=1+draw(10),extra=draw(a.length);
    let count=0;
    for(const [j,v] of a.entries()){
      if(j===extra){count++;continue;}
      if(v<low||v>=high)continue;
      count++;
    }
    question('conditions',JSON.stringify(a)+'.filter((x, i) => x >= '+low+' && x < '+high+' || i === '+extra+').length',count,0,a.length);

    const b=sample(),threshold=draw(7)-3,scale=2+draw(4);
    let net=0;
    for(const value of b){
      if(value<=threshold)net-=value;
      else net+=value*scale;
    }
    question('conditional',JSON.stringify(b)+'.map(v => v > '+threshold+' ? v * '+scale+' : 0 - v).reduce((a,b) => a+b, 0)',net,-20,145);

    const c=sample(),initial=draw(9)+1;
    let value=initial;
    for(let j=c.length-1;j>=0;j--)value=c[j]+j-value;
    question('reverse',JSON.stringify(c)+'.reduceRight((t,x,i) => x + i - t, '+initial+')',value,-45,45);

    const d=sample(),step=2+draw(4),cut=draw(13)-6;
    let index=-1;
    for(let j=0;j<d.length;j++){
      if(d[j]%step===0||d[j]<=cut)continue;
      index=j;break;
    }
    question('negation',JSON.stringify(d)+'.findIndex(v => !(v % '+step+' === 0 || v <= '+cut+'))',index,-1,d.length-1);
  }
  assert.equal(new Set(tasks.map(q=>q.input.split('\nOptions:')[0])).size,100);
  return tasks;
}
module.exports={generate};
if(require.main===module){
  const [dir,s]=process.argv.slice(2),seed=Number(s),tasks=generate(seed);
  const hash=createHash('sha256').update(JSON.stringify(tasks)).digest('hex');
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({seed,hash}),{flag:'wx'});
  run(tasks,path.join(dir,'sample.jsonl')).catch(e=>{console.error(e);process.exitCode=1;});
}

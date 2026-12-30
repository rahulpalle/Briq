// Independent fixed computations generate references. Never run code from a prompt.
const assert=require('node:assert/strict');
const {randomInt,createHash}=require('node:crypto');
const fs=require('node:fs');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const hash=s=>createHash('sha256').update(s).digest('hex');

function generate(seed){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const pick=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const rows=[];
  function add(group,question,value,choice){
    let input=question,target=String(value);
    if(choice){
      const choices=[value,value-1,value+2,value+5];
      for(let i=3;i>0;i--){
        const j=pick(i+1);
        [choices[i],choices[j]]=[choices[j],choices[i]];
      }
      const label=i=>'('+'ABCD'[i]+')';
      input+='\nChoices:\n'+choices.map((x,i)=>label(i)+' '+x).join('\n');
      target=label(choices.indexOf(value));
    }
    rows.push({group,input,target});
  }
  for(let j=0;j<20;j++){
    const n=10+pick(92),step=2+pick(7),offset=1+pick(15),limit=pick(8);
    const input=Array.from({length:6+pick(15)},()=>pick(41)-20);
    let count=0,sum=0,first=-1;
    for(let i=0;i<n;i++)if((offset+i*3)%step===1)count++;
    for(let i=0;i<input.length;i++){
      if(input[i]>limit)sum+=input[i]*step;
      if(first<0&&input[i]+i<=-offset)first=i;
    }
    add('range','In JavaScript, what does this expression return?\nArray.from({ length: '+n+' }, (value, k) => '+offset+' + 3*k).filter(v => v % '+step+' === 1).length',count,j%2);
    add('sum','Evaluate this JavaScript expression: '+JSON.stringify(input)+'.filter(x => x > '+limit+').map(x => x * '+step+').reduce((total, next) => total + next, 0)',sum,j%2===0);
    add('index','What is the result of this JavaScript expression?\n'+JSON.stringify(input)+'.findIndex((amount, pos) => amount + pos <= -'+offset+')',first,j%2);
    const pending=5+pick(80),complete=100+pick(9980),flagged=1+pick(pending-1);
    add('subset','There are '+(complete+pending)+' reports. '+pending+' are pending, including '+flagged+' flagged reports. The rest are approved. How many reports are approved?',complete,j%2===0);
    const closed=10+pick(9000),open=2+pick(25);
    add('partition','We have '+(open+closed)+' tickets. '+open+' are open. All others are closed. How many are closed?',closed,j%2);
  }
  assert.equal(new Set(rows.map(r=>r.input)).size,100);
  return rows;
}

async function run(items,dest){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const names=['text','voice'],results={};
  fs.writeFileSync(dest,'',{flag:'wx',mode:0o600});
  await browserTest(async open=>{
    for(let start=0;start<items.length;start+=20)await open(async page=>{
      for(const {input,target,group} of items.slice(start,start+20)){
        const counts=results[group]??={n:0,text:0,voice:0,identical:0};
        const record={input:hash(input),group};
        counts.n++;
        for(const mode of names){
          let reply;
          try{reply=await turn(page,input,mode==='voice',{requireReply:true});}
          catch(error){record[mode+'Error']=error.name;}
          const pass=!!reply&&reply===target;
          counts[mode]+=Number(pass);
          record[mode]={pass,reply:reply?hash(reply):null};
        }
        counts.identical+=Number(!!record.text.reply&&record.text.reply===record.voice.reply);
        fs.appendFileSync(dest,JSON.stringify(record)+'\n');
      }
    });
  });
  console.log(JSON.stringify(results));
  for(const v of Object.values(results))assert(v.text===v.n&&v.voice===v.n&&v.identical===v.n);
}
async function main(){
  const [action,dir,source]=process.argv.slice(2);
  assert(dir && ['sample','replay'].includes(action));
  if(action==='sample'){
    const seed=!source || source==='random'?randomInt(2**32):Number(source);
    const items=generate(seed);
    fs.writeFileSync(dir+'/manifest.json',JSON.stringify({seed,hash:hash(JSON.stringify(items))}),{flag:'wx'});
    console.log({seed});
    return run(items,dir+'/sample.jsonl');
  }
  const manifest=JSON.parse(fs.readFileSync(source+'/manifest.json','utf8'));
  const exam=await require('./scout-rematch.cjs').load(process.env.SCOUT_PEER_BASE);
  const prior=require('../tools/scout-lab/model-trial.cjs').cases(manifest.seed,exam);
  assert.equal(hash(JSON.stringify(prior)),manifest.hash);
  const items=prior.filter(q=>q.group==='code'||q.group==='business');
  assert.equal(items.length,40);
  return run(items,dir+'/replay.jsonl');
}
module.exports={generate,run};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});

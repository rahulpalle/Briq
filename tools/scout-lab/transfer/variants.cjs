// Property checks of the shared short-answer path. Missing data should
// defer to the rest of Scout. Count those controls separately from answers.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {digest}=require('../frontier/bank.cjs');
const {answerTurn}=require('../../../src/features/scout/scout-utilities.js');
function* variants(seed,cycles){
  let state=seed;
  const draw=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)*n);
  const pick=a=>a[draw(a.length)];
  const people=['Maya','Zoë','Ana','Jules','Rina','Hugo','Piper','Ali','Mina','Léa','Joon','Sam','Leif','Noor'];
  for(let i=0;i<cycles;i++){
    const a=20+draw(3000),b=2+draw(15),c=1+draw(b),n=3+draw(11);
    const prefix=pick(['','Please ','Could you ','Would you ']);
    const verb=pick(['Find','Calculate','Determine','What is']);
    const unit=pick(['mm','cm','m']);
    const front=draw(2),kind=front?pick(['converging','concave']):pick(['diverging','convex']);
    const o=front?2*a:3*a,v=front?2*a:a;
    const phrase=pick(['is placed','stands','lies','is positioned','is']);
    const mirror=prefix+'An object '+phrase+' '+o+' '+unit+' in front of a '+kind+' mirror. The image '+
      pick(['appears','forms','lies','is formed'])+' '+v+' '+unit+(front?' in front of':' behind')+' the mirror. '+verb+' the focal length?';
    yield ['optics',mirror,(front?a:-1.5*a)+' '+unit];
    yield ['direction missing',mirror.replace(front?'in front of the mirror':'behind the mirror','from the mirror')];
    const data=[a,-b,c,n,draw(380),draw(380)];
    const words=data.join(', ').replace('-',pick(['−','-']));
    const metric=pick(['median','range','difference between the highest and the lowest','minimum','maximum']);
    const sorted=[...data].sort((x,y)=>x-y);
    const expected=metric==='minimum'?sorted[0]:metric==='maximum'?sorted.at(-1):
      metric==='median'?(sorted[2]+sorted[3])/2:Math.max(...data)-Math.min(...data);
    const list='Here are '+pick(['the','our'])+' '+pick(['numbers','scores','counts','values'])+': '+words+'. ';
    yield ['statistics',list+pick(['What is','Find','Compute','Calculate'])+' the '+metric+'?',String(expected)];
    yield ['incomplete list',list.replace(String(a)+',','unknown,')+'What is the '+metric+'?'];
    const status=pick(['shipped','closed','processed','completed','paid','delivered']);
    const noun=pick(['orders','requests','batches','packages']);
    const inventory=a+' '+noun+' total, '+b+' not '+status+' yet, and '+c+' of those are '+pick(['delayed','flagged','on hold'])+
      '. How many '+noun+' '+pick(['were','are','have been'])+' '+status+'?';
    yield ['subsets',inventory,String(a-b)];
    yield ['impossible subset',inventory.replace('and '+c+' of','and '+(b+1)+' of')];
    const js=pick(['What does this JS expression return?\n','In JavaScript, what number will this give me? ',
      'Evaluate the following JS expression: ','In JS what value does this return? ']);
    const code='['+data+'].filter(v => v % '+b+' !== 0).reduce((s,x) => s + x, 0)';
    yield ['code',js+code+pick(['',' Give only the answer.',' Number only.']),String(data.filter(v=>v%b!==0).reduce((s,x)=>s+x,0))];
    yield ['extra code',js+code+'; other()'];
    const first=pick(people),other=pick(people.filter(p=>p!==first)),work=pick(['memo','brief','report','article','plan','proposal','book','story','letter','paper']);
    const source=draw(2)?first+' wrote the '+work+'. ':'The '+work+' was written by '+first+'. ';
    const edit=draw(2)?other+' edited the '+work+'. ':'The '+work+' was edited by '+other+'. ';
    const author=draw(2);
    yield ['attribution',source+edit+'Who '+(author?'wrote':'edited')+' the '+work+'?',author?first:other];
    const original='Convert '+a+' kilometers to meters';
    const correction=pick(['I meant','It was','Use','Make that'])+' '+(a+n)+' kilometers instead.';
    const history=[{role:'user',content:original},{role:'assistant',content:(a*1000)+' meters'}];
    yield ['corrections',correction,((a+n)*1000)+' meters',history];
  }
}

async function run(dest,seed=randomInt(2**32),cycles=5000){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  assert(Number.isInteger(cycles)&&cycles>0&&cycles<=20000);
  const {meetingCalculation}=await import('../../../server/meetings/meeting-ask.mjs');
  const report={seed,cycles,answers:0,controls:0,failures:0,examples:[],categories:{}};
  const seen=new Map();
  for(const [group,prompt,target,history=[]] of variants(seed,cycles)){
    const hash=digest(JSON.stringify([prompt,history]));
    if(seen.has(hash)){assert.equal(seen.get(hash),target);continue;}
    seen.set(hash,target);
    const direct=answerTurn(prompt,history),meeting=meetingCalculation(prompt,history);
    const stat=report.categories[group]??={n:0,failed:0};
    stat.n++;
    if(target===undefined)report.controls++;else report.answers++;
    if(direct!==target||meeting!==target){
      stat.failed++;report.failures++;
      if(stat.failed<=2)report.examples.push({group,prompt,history,target,direct,meeting});
    }
  }
  fs.writeFileSync(dest,JSON.stringify(report,null,2),{flag:'wx',mode:0o600});
  console.log('Questions',report.answers,'Guard checks',report.controls,'Failures',report.failures);
  if(report.failures)process.exitCode=1;
}
if(require.main===module)run(process.argv[2],...process.argv.slice(3).map(Number)).catch(e=>{console.error(e);process.exitCode=1;});
module.exports={variants};

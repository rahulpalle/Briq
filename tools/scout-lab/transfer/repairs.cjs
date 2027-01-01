// Recheck the shared tools through the browser and the meeting calculator.
// No model server or API is used. Keep these separate from the original scores.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {browserTest,turn}=require('../../../tests/scout-assessment-browser.cjs');
const {grade,digest}=require('../frontier/bank.cjs');

function generate(seed,cycles=20){
  let state=seed;
  const draw=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)*n);
  const pick=list=>list[draw(list.length)];
  const rows=[];
  function add(group,input,target){
    rows.push({group,input,id:digest(input),target:String(target)});
  }
  for(let i=0;i<cycles;i++){
    const a=100+draw(5000),b=10+draw(40),c=2+draw(7),s=draw(2)?1:-1;
    const iterator=pick(['item','x','j','step']);
    const seq=[];
    for(let v=s*b;v*s<a;v+=s*c)seq.push(v);
    add('code','Find the '+pick(['last','final'])+' '+pick(['integer','number','value'])+
      ' printed by the following Python snippet:\nfor '+iterator+' in range('+[s*b,s*a,s*c].join(', ')+'):\n    print('+iterator+')',seq.at(-1));
    const vehicle=pick(['bus','drone','runner','train','cyclist']);
    add('motion','A '+vehicle+' travels '+(a*c)+' meters in '+(c*60)+' seconds. At a constant speed, how far will the '+vehicle+' travel in '+b+' minutes, in meters?',a*b);
    const record=pick(['rows','observations','records','entries']);
    add('analytics','The file contains '+a+' '+record+'. '+b+' were discarded. Of the remaining '+record+', '+c+' were rejected. How many '+record+' are left?',a-b-c);
    const unit=pick(['Pakete','Kisten','Bücher','Teile']);
    add('multilingual','Wir hatten '+a+' '+unit+'. '+c+' kommen hinzu und '+b+' werden verschickt. Wie viele '+unit+' haben wir noch?',a+c-b);
    const deposit=draw(2);
    const event=deposit?'We had no inflows other than one deposit. There was a $'+b+' withdrawal. Find the deposit amount.':
      'I recorded no outflows besides one withdrawal. There was a $'+b+' deposit. Calculate the withdrawal amount.';
    add('finance','The opening balance was $'+a+'. The closing balance was $'+(a+(deposit?c:-c))+'. '+event,b+c);
  }
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  return rows;
}

async function verify(dir){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT);
  const {meetingCalculation}=await import('../../../server/meetings/meeting-ask.mjs');
  const previous=JSON.parse(fs.readFileSync(path.join(dir,'holdout','trial.json'))).rows;
  const ids=new Set(previous.map(r=>r.id));
  const seed=randomInt(2**32),fresh=generate(seed);
  assert(fresh.every(row=>!ids.has(row.id)));
  const rows=[...previous.filter(row=>[2,4,7,12,17].includes(row.i)),...fresh];
  const file=path.join(dir,'repair-attempts.jsonl');
  fs.writeFileSync(path.join(dir,'repairs.json'),JSON.stringify({seed,rows}),{flag:'wx',mode:0o600});
  const fd=fs.openSync(file,'wx',0o600);
  let hits=0;
  try{
    await browserTest(async open=>{
      for(let i=0;i<rows.length;i+=15)await open(async page=>{
        for(const {group,input,id,target} of rows.slice(i,i+15)){
          for(const mode of ['chat','call-transcript','meeting']){
            const start=Date.now();
            let answer,error;
            try{
              answer=mode==='meeting'?meetingCalculation(input):await turn(page,input,mode==='call-transcript',{requireReply:true});
            }catch{error='turn failed';}
            const pass=!error&&grade(answer,target);
            if(pass)hits++;
            fs.writeSync(fd,JSON.stringify({id,group,mode,replay:ids.has(id),pass,elapsed:Date.now()-start,error,hash:digest(answer||'')})+'\n');
          }
        }
      });
    });
  }finally{fs.closeSync(fd);}
  console.log('Correct',hits,'Total',3*rows.length);
  assert.equal(hits,3*rows.length);
}
module.exports={generate};
if(require.main===module)verify(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});

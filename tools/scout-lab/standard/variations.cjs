// Scope of these internal stress questions is narrow. They are not public benchmark items.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {digest}=require('../frontier/bank.cjs');
const {variation}=require('../frontier/challenge.cjs');
const dir=process.argv[2],seed=process.argv[3]?+process.argv[3]:randomInt(2**32);
let state=seed;
const next=max=>Math.floor((state=(Math.imul(state,1664525)+1013904223)>>>0)*max/2**32);
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json')));
const {rows}=read('reworded');
assert.deepEqual(rows,variation(read('reworded').seed));
const tests=[];
const seen=new Set(['reworded','fresh','replay'].flatMap(f=>read(f).rows.map(r=>r.id)));
function question(i,text,t){
  const input=text+' Give only the answer without units or explanation.';
  const id=digest(input);
  assert(!seen.has(id));seen.add(id);
  tests.push({id,seed,i,input,target:String(t)});
}
for(let j=0;j<4;j++){
  const people=['Tara','Omar','Fern','Nico','Vera','Lana','Ravi','Ben','Mina','Sam','Nora','Max'];
  const draw=()=>people.splice(next(people.length),1)[0];
  const order=[draw(),draw(),draw(),draw()];
  const excluded=order.map((_,i)=>i<j || (i>j&&next(2)));
  const status=order.map((name,i)=>name+' is '+(excluded[i]?'on hold':'eligible')).join('. ');
  question(12,'Serve only eligible applicants in arrival order. The line from first to last is '+order.join(', ')+'. '+status+'. Who is served next?',order.find((_,i)=>!excluded[i]));
  const [submitter,author,editor]=[draw(),draw(),draw()];
  const text=j%2?author+' wrote the analysis. '+editor+' proofread it before '+submitter+' delivered it to the team.':
    submitter+' uploaded an analysis written by '+author+'. '+editor+' made a formatting change.';
  const edit=j===2;
  question(18,text+' '+(edit?'Who made the formatting change?':'Who authored the original analysis?'),edit?editor:author);
  const n=next(15)+3,k=next(7)+2,extra=next(15)+2,unit=['badges','tickets','shirts','kits'][j];
  question(15,'Order '+(120+next(210))+' '+unit+'. Actually, order '+n+' '+unit+' for each of '+k+' groups plus '+extra+' extra '+unit+'. How many '+unit+' are needed?',n*k+extra);
}
const save=(name,content)=>fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(content),{flag:'wx',mode:0o600});
save('transferchecks',{seed,rows:tests});
save('fixes',{rows:rows.filter(r=>[12,15,18].includes(r.i))});
console.log('Transfer seed',seed);

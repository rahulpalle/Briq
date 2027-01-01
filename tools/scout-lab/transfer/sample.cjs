// Freeze independent numeric and natural-language variants before grading either profile.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {digest}=require('../frontier/bank.cjs');
function sample(seed){
  let s=seed;
  const draw=n=>((s=Math.imul(1664525,s)+1013904223>>>0)>>>6)%n;
  const names=['Esme','Jaya','Micah','Finley','Leila','Jin','Omar','Lin','Mei','Alba','Vera','Kai'];
  const name=()=>names.splice(draw(names.length),1)[0];
  const rows=[];
  function add(group,text,target,format=' Give only the answer without units or explanation.'){
    const input=text+format;
    rows.push({i:rows.length,group,input,target:String(target),id:digest(input)});
  }
  for(let k=0;k<2;k++){
    const a=35+draw(63),b=5+draw(10),c=1+draw(4),d=18+draw(14),n=110+draw(400),p=name(),q=name(),r=name();
    add('operations',k?'Of '+n+' cases, '+b+' are still open. '+c+' of those open cases are escalated. The rest are closed. How many closed cases are there?':
      'Can you check the shipment numbers? '+a+' parcels total, '+b+' not sent yet, and '+c+' of those are on hold. How many have been sent?',(k?n:a)-b);
    add('code',k?'In JS what number does this give me? [0, '+a+', '+b+', '+d+', '+n+'].filter(x => x > '+b+').length':
      'What does this JavaScript expression return?\nArray.from({length: '+a+'}, (_, j) => j + 1).filter(n => n % '+b+' === 0).length',k?3:Math.floor(a/b));
    add('optics',k?'An object is '+a+' cm in front of a converging mirror. The real image forms '+a+' cm in front of it. What is the focal length in cm?':
      'A convex mirror forms a virtual image '+b+' cm behind the mirror. An object is '+(2*b)+' cm in front of it. What is its signed focal length in cm?',k?a/2:-2*b);
    add('finance',k?'A client paid us $'+n+'. We refunded $'+d+' and paid $'+b+' in fees. A separate $'+a+' invoice is unpaid. How much cash did we net?':
      'I got $'+n+' from sales and paid $'+a+' in rent. $'+d+' is still owed to me. What is the net change in cash?',n-(k?d+b:a));
    add('attribution',k?p+' reported that '+q+' wrote memo '+a+'. '+r+' edited it. Whose words did the editor revise?':
      'Reference '+n+' was written by '+p+', reviewed by '+q+' and translated by '+r+'. Who translated it?',k?q:r);
    add('corrections',k?'I said '+a+' tickets. Sorry, make it '+b+' tickets per site for '+c+' sites. How many total?':
      'Order '+a+' units. Actually, decrease the order by '+c+'. Ignore the earlier suggestion of '+d+'. What is the final quantity?',k?b*c:a-c);
    add('analytics',k?'Find the median of '+[b,n,d,a,c].join(', ')+'.':
      'Here are our counts: '+[a,b,c,d,n].join(', ')+'. What is the difference between the largest and the smallest?',k?d:n-c);
    add('policy','Only receipts above $'+a+' need approval. I have a receipt for $'+(k?a+c:a)+'. Does it need approval?',k?'yes':'no',' Reply yes or no.');
    add('multilingual',k?'Tenemos '+a+' cajas de '+b+' piezas cada una y regalamos '+d+' piezas. ¿Cuántas piezas nos quedan?':
      'Il reste '+n+' places. Après '+d+' réservations puis '+b+' annulations de celles-ci, combien de places sont libres ?',k?a*b-d:n-d+b,k?' Responde solo con el número.':' Réponds uniquement par le nombre.');
    add('meetings',k?q+' volunteered to cover Tuesday. '+r+' suggested '+p+' instead, but the change was rejected. Who covers Tuesday?':
      p+' offered a '+a+' day trial. We voted to shorten it by '+b+' days. A later request for '+c+' extra days failed. How many days were approved?',k?q:a-b);
    add('writing',k?'Edit only the verb to agree with the subject: The '+a+' crates is ready.':
      'Put this in active voice, keeping the meaning: '+n+' copies were signed by '+p+'.',k?'The '+a+' crates are ready.':p+' signed '+n+' copies.',' Give only the revised sentence.');
    add('reasoning','Of '+n+' residents, all people with a permit may enter. '+p+(k?' may enter. Does it follow that '+p+' has a permit?':' has a permit. Does it follow that '+p+' may enter?'),k?'no':'yes',' Reply yes or no.');
  }
  return rows;
}
function freeze(folder,replay){
  const seed=randomInt(2**32),rows=[];
  if(replay){
    const old=JSON.parse(fs.readFileSync(replay));
    for(const i of [1,48,53,57,68,93]){
      const {group,input,target}=old[i];
      rows.push({group:'prior-'+group,input,target,id:digest(input),archived:i});
    }
  }
  rows.push(...sample(seed));rows.forEach((row,i)=>row.i=i);
  assert.equal(rows.length,new Set(rows.map(x=>x.id)).size);
  const payload=JSON.stringify({seed,rows});
  fs.writeFileSync(path.join(folder,'trial.json'),payload,{flag:'wx',mode:0o600});
  console.log('Frozen',seed,rows.length,digest(payload));
}
module.exports={sample};
if(require.main===module)freeze(...process.argv.slice(2));

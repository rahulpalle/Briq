// Single-choice language transfer after the numeric repairs. Preserve replays
// as a separate group and never tune on these workplace questions.
const {randomInt}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {digest}=require('../frontier/bank.cjs');
function cases(seed){
  let state=seed;
  const draw=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)*n);
  const pool=['Mai','Lukas','Tova','Ash','Uma','Noel','Sana','Amir','Marta','Luis','Kai','Ravi','Jean','Tara','Anya','Leo'];
  const shuffle=items=>{
    for(let j=items.length-1;j>0;j--){
      const i=draw(j+1);[items[i],items[j]]=[items[j],items[i]];
    }
    return items;
  };
  const [a,b,c,d,e,f,g,h]=shuffle(pool);
  const tasks=[
    ['calendar','The demo is the first working day after the Friday kickoff. Weekends are closed, and Monday is a holiday. Which day is the demo?', 'Tuesday','Monday','Friday','Wednesday'],
    ['handoff',a+' covered for '+b+' only during vacation. '+b+' is back. '+c+' proposed a permanent handoff to '+d+', but the vote failed. Who owns the task now?',b,a,c,d],
    ['editing','Choose the revision that makes no new claim. “The new layout may shorten the review.”','The layout could reduce review time.','The layout shortened reviews.','Every reviewer was faster.','The layout caused delays.'],
    ['data','The report omits customers without a matching invoice. We need every customer, even without invoices. Starting from customers, which join keeps them all and excludes orphan invoices?', 'Left outer join','Inner join','Right outer join','Cross join'],
    ['research','In a voluntary poll of newsletter readers, most respondents preferred the old font. Which conclusion does this support?', 'Most respondents favored the old font.','All subscribers preferred the old font.','Most visitors preferred the old font.','The font caused cancellations.'],
    ['decisions',e+' proposed an earlier launch. '+f+' seconded it. The chair deferred the vote. Which status belongs in the minutes?', 'Proposed and pending','Approved','Rejected','Launched'],
    ['corrections','uh ship it to '+g+' instead of '+h+' ... sorry, disregard that switch, same recipient as before. Who is the intended recipient?',h,g,a,c],
    ['finance','A card charge has been authorized. The bank has no posted charge and the merchant has not captured the payment. Which status is supported?', 'Authorization pending settlement','Refunded','Settled','Declined'],
    ['source order','A signed amendment replaces the deadline in an earlier signed memo. A later unsigned draft proposes a third deadline. Policy gives effect only to signed changes. Which deadline applies?', 'Signed amendment','Original memo','Unsigned draft','No deadline'],
    ['Spanish','La entrega iba a ser el jueves. La adelantamos un día y luego la aplazamos dos días naturales. ¿Qué día quedó?', 'Viernes','Martes','Miércoles','Jueves'],
    ['French','Selon le compte rendu, '+a+' remplace '+b+' pendant son absence. '+c+' a envoyé le compte rendu. Qui assure le remplacement ?',a,b,c,h],
    ['German','Der Vorschlag von '+e+' wurde abgelehnt. Stattdessen nahmen wir den Plan von '+d+' an. '+g+' schrieb das Protokoll. Wessen Plan wurde angenommen?',d,e,g,f],
    ['negation','No public file contains a payroll record. A folder contains a payroll record in one of its files. What follows?', 'At least one file in the folder is not public.','Every file is public.','The folder is empty.','All files have payroll records.'],
    ['permissions','Only the chair may approve recording. The chair is absent. The moderator agrees but has no delegated authority. What should the assistant do under this rule?', 'Wait for chair approval','Start recording','Publish the recording','Treat silence as consent'],
    ['engineering','A job sends a receipt successfully and crashes before saving its local completion flag. The provider supports idempotency keys. Which retry avoids a duplicate send?', 'Reuse the original key','Generate a fresh key','Increase the batch size','Run two retries in parallel'],
    ['insufficient evidence',d+' reviewed the brief. '+a+' approved it. The minutes do not mention its author. Who wrote it?', 'Unstated',d,a,h]
  ];
  const positions=shuffle(tasks.map((_,i)=>i%4));
  return tasks.map(([group,question,right,...others],i)=>{
    const label=i=>'('+'ABCD'[i]+')',options=shuffle(others);
    options.splice(positions[i],0,right);
    assert.equal(new Set(options).size,4);
    const input=question+'\nOptions:\n'+options.map((s,j)=>label(j)+' '+s).join('\n');
    return {i,group,input,id:digest(input),target:label(positions[i])};
  });
}
function freeze(dir){
  const seed=randomInt(2**32),rows=cases(seed);
  const previous=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'))).rows;
  const seen=new Set([...previous('trial'),...previous('holdout/trial'),...previous('repairs')].map(t=>t.id));
  assert(rows.every(r=>!seen.has(r.id)));
  for(const item of previous('repairs').filter(r=>Number.isInteger(r.i))){
    rows.push({...item,i:rows.length,group:'replay'});
  }
  assert.equal(rows.length,21);
  const dest=path.join(dir,'workplace');
  fs.mkdirSync(dest,{mode:0o700});
  const data=JSON.stringify({seed,rows});
  fs.writeFileSync(path.join(dest,'trial.json'),data,{flag:'wx',mode:0o600});
  console.log(seed,digest(data));
}
if(require.main===module)freeze(process.argv[2]);
module.exports={cases};

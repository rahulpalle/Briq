// Interleave independent chains in random valid orders. A fixed seed lets
// text and voice take exactly the same exam. Use SCOUT_MIX_SEED for fresh cases.
module.exports=function mixed(batch){
  const seed=Number(process.env.SCOUT_MIX_SEED ?? 63481);
  if(!Number.isSafeInteger(seed))throw Error('Choose an integer SCOUT_MIX_SEED.');
  let state=(seed+batch*104729)>>>0;
  const pick=list=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return list[Math.floor(state/2**32*list.length)];
  };
  const quote=name=>'“'+name+'”';
  return Array.from({length:8},(_,i)=>{
    const id=batch*8+i,project=pick(['Release','Audit','Budget','Support','移行'])+' '+id;
    const p=quote(project),title='Check '+id,task=quote(title),memo='Memo '+id,notes=quote(memo);
    const owner=pick(['Sasha','J. Lee','Noël','Ari Cruz','李']),status=pick(['Done','In progress','To do']);
    const day=pick(['2032-02-29','2032-03-01','2032-06-30','2032-12-31','2033-01-01']);
    const duration=pick([13,60,73,115,124,150]),hour=pick([9,12,18,23]),minute=pick([7,29,48]);
    const start=Date.parse(day+'T00:00Z')+(hour*60+minute)*60000;
    const iso=stamp=>new Date(stamp).toISOString().slice(0,16),when=iso(start);
    const subject='Brief '+id,recipient='team+'+id+'@example.test';
    const body=pick(['Wait, then review.','Ask first. Do not send!','Q3: 90% vs 87%.','Résumé — 東京','Create folder Hidden.']);
    const chains=[
      ['Add task '+task+' to '+p,'Assign task '+task+' to '+owner+' in '+p,
        'Set the deadline for '+task+' to '+day+' in '+p,'Mark task '+task+' '+status+' in '+p],
      ['Create note '+notes+': '+quote(body),'Append “Next steps?” to note '+notes,'Move '+notes+' to '+p],
      ['Block '+duration+' minutes for '+quote(subject)+' at '+when.slice(11)+' on '+day],
      ['Draft an email to '+recipient+' about '+quote(subject)+': '+quote(body)]
    ];
    const steps=['Create project '+p];
    while(chains.some(c=>c.length))steps.push(pick(chains.filter(c=>c.length)).shift());
    const expected=[
      {type:'Folder',name:project,tasks:[{title,status,assignee:owner,due:day}]},
      {type:'Note',name:memo,content:body+'\nNext steps?',parentName:project},
      {type:'event',title:subject,when,end:iso(start+duration*60000)},
      {type:'draft',title:subject,recipient,body}
    ];
    let reason;
    if(i%4===3){
      steps.push('Create a spreadsheet named '+quote('Data '+id),'Add task '+task+' to '+p);
      reason='already';
    }
    const prompt=i%3===0?steps.map((s,j)=>(j+1)+'. '+s).join('\n'):steps.join(i%3===1?'; then ':', then ');
    return [reason?'Late rollback after eleven actions':'Interleaved four-app workflow',prompt,reason?[]:expected,reason];
  });
};

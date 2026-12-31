const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {releases}=require('../../../tests/scout-workplace.cjs');
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const quotas={reasoning:1000,science:1000,coding:1000,business:1000,research:1000,writing:750,
  documents:750,automation:1000,voice:1000,meetings:500,memory:500,permissions:500};
// The oracle uses independent arithmetic, UTC calendar math, and native array
// operations. No generated code, files, models, or Scout responses are evaluated.
function generate(seed){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>Math.floor(((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32)*n);
  const rows=[],grossProfitPairs=new Set();
  const add=(category,name,input,expected,fixture=null,kind='question')=>{
    const id=hash([input,fixture]);
    rows.push({id,category,name,input,fixture,kind,expected:String(expected)});
  };
  const sorted=values=>[...values].sort((a,b)=>a-b);
  const sum=values=>values.reduce((a,b)=>a+b,0);
  const iso=date=>date.toISOString().slice(0,10);
  const label=seed.toString(36);
  for(let i=0;i<1000;i++){
    const a=80+i+draw(5000),b=2+draw(71),d=1+draw(14);
    const v=[a,b,draw(1000),draw(1000),d,draw(600),draw(511)];
    const sortedV=sorted(v),k=i%5;
    if(k===0)add('reasoning','median','What is the median of '+v.join(', ')+'?',sortedV[3]);
    if(k===1)add('reasoning','calendar','What is the date '+a+' days after '+iso(new Date(Date.UTC(2029,0,i+1)))+'?',iso(new Date(Date.UTC(2029,0,i+a+1))));
    if(k===2)add('reasoning','arithmetic','Calculate ('+a+' - '+d+') * '+b+' + '+i,(a-d)*b+i);
    if(k===3)add('reasoning','mean','Find the arithmetic mean of '+v.map(x=>x*v.length).join(', ')+'.',sum(v));
    if(k===4)add('reasoning','range','What is the range of '+v.join(', ')+'?',sortedV.at(-1)-sortedV[0]);
    const n=1000+i+seed%100000;
    if(k===0)add('science','energy','What is the kinetic energy of a '+(2*b)+' kg object moving at '+n+' m/s?',b*n*n);
    if(k===1)add('science','length','Convert '+n+' kilometers to meters',n*1000+' meters');
    if(k===2)add('science','motion','How far does a car travel at '+b+' km/h for '+(i+1)+' hours?',b*(i+1)+' km');
    if(k===3)add('science','temperature','Convert '+n*5+' Celsius to Fahrenheit',n*9+32+' °F');
    if(k===4)add('science','power','What is the average power in watts if '+(n*b)+' joules are transferred in '+b+' seconds?',n);
    const nums=[...v,-b,-a],js='Evaluate this JavaScript expression: ['+nums+']';
    if(k===0)add('coding','conditional fold',js+'.reduce((s,x)=>x>0?s+x:s,0)',sum(v));
    if(k===1)add('coding','find last',js+'.findLastIndex(x=>x>'+b+')',nums.findLastIndex(x=>x>b));
    if(k===2)add('coding','filter map',js+'.filter(x=>x%2===0).map(x=>x*3).length',nums.filter(x=>x%2===0).length);
    if(k===3)add('coding','reverse fold',js+'.reduceRight((s,x)=>x-s,0)',nums.reduceRight((s,x)=>x-s,0));
    if(k===4)add('coding','branch','Evaluate the following JS expression: ['+nums+'].map(x=>x<0?-x:x).at(-2)',b);
    if(k===0){
      // Preserve the random stream and all unaffected fixtures on a collision.
      let profit=a;
      while(grossProfitPairs.has(profit+','+b))profit+=10000;
      grossProfitPairs.add(profit+','+b);
      add('business','gross profit','Calculate gross profit with $'+(profit+b)+' in revenue and $'+b+' in cost of goods sold.',
        '$'+profit.toLocaleString('en-US')+' gross profit, before operating expenses.');
    }
    if(k===1)add('business','change','What is the percentage change from '+n*100+' to '+n*(100+b)+'?',b+'%');
    if(k===2)add('business','decrease','Calculate the percent change from '+n*100+' to '+n*(100-b)+'.','-'+b+'%');
    if(k===3)add('business','gross margin','Calculate gross margin with $'+100*n+' in revenue and $'+(100-b)*n+' in cost of goods sold.',b+'% gross margin, before operating expenses.');
    if(k===4)add('business','break even','What is the break-even quantity with $'+(n*d)+' in fixed costs, a unit price of $'+(b+d)+' and a variable cost of $'+b+' per unit?',n+' units');
    const code='AC'+n;
    if(i<500){
      const col=['units','net','price','returns'][i%4],data=[a,b,d,n];
      const src='name,'+col+',cost\n'+['West','North','East','South'].map((t,j)=>[t,data[j],v[j]].join(',')).join('\n');
      const action=['total','minimum','maximum','lookup','median'][i%5];
      const op=action==='lookup'?col+' of East':action+' '+col;
      add('documents','csv '+action,src+'\nWhat is the '+op+'?', [sum(data),Math.min(...data),Math.max(...data),d,(sorted(data)[1]+sorted(data)[2])/2][i%5]);
      const order=i%2===0,lines=['Review '+code+' before '+b+' pm','Retain “'+a+'” exactly.','Café · '+d+' units'];
      add('writing',order?'numbered list':'bulleted list','Format these lines as a '+(order?'numbered':'bulleted')+' list, preserving the wording:\n'+lines.join('\n'),
        lines.map((s,j)=>(order?(j+1)+'. ':'- ')+s).join('\n'));
      const name=['sales','incident','forecast','renewal','budget'][i%5];
      const sources=[
        {id:'old',name:'Earlier memo',type:'Note',content:'Approved '+code+'7 '+name+' memo for the entire team.',updated:90},
        {id:'match',name:'Quarterly report',type:'Note',content:'Approved '+code+' '+name+' memo. Signed amount '+a+'.',updated:10},
        {id:'other',name:'Private',type:'Note',content:code+' '+name,trash:true}
      ];
      add('research','identifier retrieval',code+' '+name,'match',sources,'search');
      const quote='Confirmed '+code+' value '+b+' for '+name+'.';
      const context=JSON.stringify({sources:[{name:'Summary',text:'Draft.'},{name:'Ledger',text:quote}]});
      const citation=['[Source: Ledger] “'+quote+'”','[Source: Ledger] “'+quote.replace(' '+b+' ',' '+(b+1)+' ')+'”',
        '[Source: Summary] “'+quote+'”','[Source: Ledger] “'+quote,'[Source: Missing]'][k];
      add('research','citation validation',citation,k===0?'accept':'reject',context,'citation');
      const key='Region '+code;
      add('memory','opt-in memory',key,k,{i,key,amount:a},'memory');
      const pairs=[['North',a],['East',n],['West',b]],stage={kind:'dashboard',title:code,metric:'Sales',style:'bar',rows:pairs};
      const prompts=['What is the total sales?','What is the median sales?','Highlight East','Switch to a line chart','What is the sales for West?'];
      add('meetings','stage '+k,prompts[k],['Total Sales: '+(a+n+b).toLocaleString('en-US')+'.','Median Sales: '+sorted([a,n,b])[1].toLocaleString('en-US')+'.','1','line','Sales for West: '+b+'.'][k],stage,'stage');
      if(i<250)add('permissions','meeting host boundary',['mute ','remove ','admit ','decline ','present the dashboard for '][k]+code,'denied',{code},'access');
    }
  }
  for(let j=0;j<3;j++)for(const task of releases((seed+j)>>>0).slice(0,j===2?50:100))
    add('writing','release notes',task.input,task.expected);
  assert.equal(rows.length,7500);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'Duplicate case');
  return rows;
}
module.exports={generate,quotas,hash};

// Fresh transfer test. No production requests, training examples or automatic model changes.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {sample}=require('./sample.cjs'),{holdout}=require('./holdout.cjs');
const {digest}=require('../frontier/bank.cjs');

function round(seed,excluded=[],size=300){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  assert(Number.isInteger(size)&&size>0&&size<=300);
  let state=seed;
  function rand(n){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return Math.floor(state/2**32*n);
  }
  function shuffle(items){
    for(let i=items.length-1;i>0;i--){
      const j=rand(i+1);
      [items[i],items[j]]=[items[j],items[i]];
    }
    return items;
  }
  const groups=[...new Set(sample(seed).map(row=>row.group))];
  const seen=new Set(excluded),rows=[];
  // Mix in unseen families. Vary operands, critical roles and answer direction
  // independently of evaluation order, never add a nonce to make a question unique.
  function fresh(){
    const [p,q,r]=shuffle(['Amal','Eden','Rio','Dev','Zoe','Nina','Sol','Yael','Sora','Cory','Lou','Mia','Ben','Mo']);
    const a=50+rand(750),b=5+rand(35),c=2+rand(11),k=rand(2);
    const out=[];
    const add=(group,prompt,value,format='Number only.')=>{
      const input=prompt+' '+format;
      out.push({group,input,target:String(value),id:digest(input)});
    };
    add('operations','We need to pack '+a+' units in cartons of '+b+'. How many cartons including any partly filled one?',Math.ceil(a/b));
    add('code','Evaluate the JavaScript expression ['+[a,b,c].join(', ')+'].map(n => n % '+(c+1)+').reduce((a, v) => a + v, 0).',a%(c+1)+b%(c+1)+c);
    add('optics','A thin converging lens forms a real image at '+(b+c)*b+' cm. The real object is '+(b+c)*c+' cm away. What is the focal length in cm?',b*c);
    add('finance','A contract pays $'+a+' a month for '+c+' months with a one-time fee of $'+b+' deducted from our payout. How many dollars will we receive?',a*c-b);
    const who=k?p:q;
    add('attribution',r+' quoted '+p+' in a draft. '+q+' approved '+r+'’s draft. Who '+(k?'was quoted':'approved the draft')+'?',who,'Name only.');
    add('corrections','uh i meant '+a+' plus delivery, not '+(a+b)+'. delivery is '+c+' now, was '+b+'. total?',a+c);
    add('analytics','What is the arithmetic mean of '+[a-b,a+c,a+b,a-c].join(', ')+'?',a);
    add('policy','A batch passes if and only if it contains at least '+a+' units. We shipped '+(a-b)+' plus '+(k?b:b-1)+' replacements together. Pass?',k?'yes':'no','Yes or no.');
    add('multilingual','Ci sono '+a+' biglietti. Ogni gruppo di '+c+' persone compra un biglietto a testa. Quanti gruppi interi possiamo ammettere?',Math.floor(a/c),'Solo il numero.');
    add('meetings',p+' proposed '+a+' seats. '+q+' proposed '+(a+b)+'. We approved only '+who+'’s proposal. How many seats?',k?a:a+b);
    add('writing','Use the plural of the noun in parentheses. Return the complete sentence. '+p+' found '+a+' (mouse).',p+' found '+a+' mice.','No commentary.');
    add('reasoning',p+' arrived '+b+' minutes before '+q+'. '+r+' arrived '+c+' minutes after '+q+'. Who arrived '+(k?'first':'last')+'?',k?p:r,'Name only.');
    return out;
  }
  for(let index=0;index<size;index++){
    const pending=new Set(groups);
    // Draw each subject independently so nearby prompts never imply an
    // answer key. Rotate all three sources within every balanced block.
    const queue=shuffle(groups.slice());
    const sources=[fresh,()=>sample(rand(2**32)),()=>holdout(rand(2**32))];
    for(let tries=0;pending.size;tries++){
      assert(tries<100,'Insufficient fresh prompts');
      for(const group of queue){
        if(!pending.has(group))continue;
        const source=tries>=8?fresh:sources[(index+groups.indexOf(group))%3];
        const row=shuffle(source()).find(item=>item.group===group&&!seen.has(item.id));
        if(!row)continue;
        pending.delete(group);
        seen.add(row.id);
        rows.push({...row,i:rows.length});
      }
    }
  }
  return {seed,groups,size,rows};
}
if(require.main===module){
  const [file,...previous]=process.argv.slice(2);
  const excluded=previous.flatMap(name=>{
    const bank=JSON.parse(fs.readFileSync(name,'utf8'));
    return (bank.rows||bank).map(r=>r.input?digest(r.input):r.id);
  });
  const bank=round(crypto.randomInt(2**32),excluded);
  fs.writeFileSync(file,JSON.stringify(bank,null,2),{flag:'wx',mode:0o600});
  console.log(bank.seed,bank.groups.length,bank.size,bank.rows.length);
}
module.exports={round};

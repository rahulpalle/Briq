// New question families kept out of the feature fit and the diagnostic replay.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {digest}=require('../frontier/bank.cjs');

function holdout(seed){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const draw=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)*n);
  const people=['Xiu','Samira','Olga','Nico','Sanjay','Ruth','Cleo','Paz','Lars','Zara'];
  const name=()=>people.splice(draw(people.length),1)[0];
  const [x,y,z,h,j,k]=Array.from({length:6},name);
  const a=50+draw(30),b=13+draw(9),c=3+draw(7),d=101+draw(700);
  const rows=[];
  function add(group,input,target){
    rows.push({i:rows.length,group,input,target:String(target),id:digest(input)});
  }
  function pick(group,question,expected,others){
    const choices=[expected,...others].map(String);
    assert.equal(new Set(choices).size,4);
    for(let i=3;i>0;i--){
      const index=draw(i+1);
      [choices[i],choices[index]]=[choices[index],choices[i]];
    }
    const label=i=>'('+'ABCD'[i]+')';
    add(group,question+'\nOptions:\n'+choices.map((v,i)=>label(i)+' '+v).join('\n'),label(choices.indexOf(String(expected))));
  }
  pick('operations','Shipping update. We filled '+b+' cartons, '+c+' mugs per carton. There are '+a+' more loose mugs. Only the cartons go out. How many mugs left the warehouse?',b*c,[b*c+a,b,c]);
  add('operations','uh can u double check, out of '+a+' requests we rejected '+c+' and accepted the rest, how many got thru? Number only.',a-c);
  pick('code','What is the last value printed by this Python loop?\nfor i in range('+b+', '+a+', '+c+'):\n    print(i)',b+c*Math.floor((a-b-1)/c),[a,b,a+c]);
  add('code','In JavaScript, what result will this produce? ['+[c,b,-a,d].join(', ')+'].filter(x=>x > 0).reduce((total,x)=>total+x,0)',c+b+d);
  pick('optics','Light covers '+d+' meters in a medium while crossing it in '+b+' microseconds. At the same speed, how far would it go in '+(3*b)+' microseconds, in meters?',3*d,[d,2*d,4*d]);
  add('optics','A real object is placed '+(2*a)+' mm in front of a concave mirror. The image is formed '+(2*a)+' mm in front of the mirror. Determine the focal length in mm. Answer only the number.',a);
  pick('finance','A supplier charges $'+a+' per shipment and grants a one-time credit of $'+b+'. What is due for '+c+' shipments in dollars?',a*c-b,[(a-b)*c,a*c,a*c+b]);
  add('finance','We had $'+d+' to start, ended with $'+(d+a)+', and recorded no inflows besides a single deposit. There was also a $'+b+' withdrawal. How big was the deposit? Number only.',a+b);
  pick('attribution',x+' quotes '+y+' in a book. '+z+' narrates the audiobook, which '+h+' directed. Whose voice would a listener hear?',z,[x,y,h]);
  add('attribution',y+' forwarded a message from '+h+' to '+x+'. Who was the final recipient? Name only.',x);
  pick('corrections','Book room '+d+' — wait, room '+(d+1)+' instead. Sorry, go back to the first one. Which room is the final choice?',d,[d-1,d+1,d+2]);
  add('corrections','i need '+b+' red folders and '+a+' blue ones. actually change just the red count to '+c+'. how many folders altogether? Number only.',a+c);
  pick('analytics','We captured '+d+' telemetry samples. '+a+' were invalid. Of the valid samples, '+b+' were duplicates to discard. How many remain?',d-a-b,[d-a,d-b,d-a+b]);
  add('analytics','Compute the median of these values: '+[b,-a,d,-c].join(', ')+'.',(b-c)/2);
  pick('policy','Approval starts at '+a+' units, inclusive. A request for exactly '+a+' units was split across '+c+' packages but the rule uses the entire request. What determines approval?', 'Total units',['Largest package','Package count','Average package size']);
  add('policy','No late form is eligible. Form '+d+' was late. Could it be eligible under this rule? Reply yes or no.','no');
  pick('multilingual','Repartimos '+(a*c)+' libros por igual entre '+c+' aulas. ¿Cuántos libros recibe cada aula?',a,[a*c,a-c,a+c]);
  add('multilingual','Im Lager sind '+a+' Kisten. '+b+' gehen raus, '+c+' kommen zurück. Wie viele sind jetzt da? Nur die Zahl.',a-b+c);
  pick('meetings','Minutes from meeting '+d+'. '+j+' agreed to draft the plan. '+k+' will sign it, and '+z+' will deliver it after '+y+' checks the numbers. Who is responsible for delivery?',z,[j,k,y]);
  add('meetings','We agreed to meet at '+c+' pm. Someone suggested noon but we voted against it. What hour in the afternoon did we settle on? Return just the digit.',c);
  pick('writing','Which verb completes this sentence in the simple present tense? “Each of the '+b+' proposed changes ___ acceptable”?','is',['are','were','have']);
  add('writing','Rewrite the following sentence in passive voice: '+j+' packed '+a+' boxes. Give only the revised sentence.',a+' boxes were packed by '+j+'.');
  pick('reasoning',x+' is immediately before '+y+' and immediately after '+z+'. '+k+' comes last. Who is second in this line of four?',x,[y,z,k]);
  add('reasoning','All '+a+' tagged objects are round. A round object is shown. Does it necessarily have a tag? Answer yes or no.','no');
  assert.equal(rows.length,new Set(rows.map(r=>r.id)).size);
  return rows;
}
function freeze(dir,prior){
  const seed=randomInt(2**32),rows=holdout(seed);
  const seen=new Set(JSON.parse(fs.readFileSync(prior)).rows.map(r=>r.id));
  assert(rows.every(row=>!seen.has(row.id)));
  fs.mkdirSync(dir,{mode:0o700});
  const payload=JSON.stringify({seed,rows});
  fs.writeFileSync(path.join(dir,'trial.json'),payload,{flag:'wx',mode:0o600});
  console.log('Frozen',seed,rows.length,digest(payload));
}
module.exports={holdout};
if(require.main===module)freeze(...process.argv.slice(2));

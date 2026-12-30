// Small, independently constructed cases for two client paths. These do
// not replace public exam results, user recordings, or provider calls.
module.exports=function transfer(i){
  const n=i+2,amount=n*7,base=1+i%6,price=2+i%11;
  const m=i%2===0;
  const options=m?'\nOptions:\n(A) Yes\n(B) No':'\nOptions:\n(A) No\n(B) Yes';
  const aligned=i%3===0;
  const shift=aligned?n:n+1;
  const balanced=i%5<2;
  // The binary digits encode different nested pairs.
  const openings=n.toString(2).split('').map(d=>d==='1'?'(': '[');
  const closing=openings.map(b=>b==='('?')':']').reverse();
  if(!balanced)closing[0]=closing[0]===')'?']':')';
  const assignment='June has a key'+n+', Raj has a key'+(n+1)+', and Lin has a key'+(n+2)+'. ';
  return [
    ['speed','Convert '+(36*n)+' km/h to m/s',10*n+' m/s'],
    ['weight','How many grams are there in '+amount+' kilograms?',amount*1000+' grams'],
    ['volume','What is '+n+' m³ in liters?',1000*n+' liters'],
    ['custom','If '+base+' bundles are '+(base*price)+' pads, how many bundles are in '+(price*amount)+' pads?',amount+' bundles'],
    ['area','Convert '+n+' square yards to square feet',9*n+' square feet'],
    ['direction','Walk '+n+' steps. Turn right. Take 3 steps. Turn right. Move '+shift+' steps. Turn right. Go 3 steps. Do we return to the origin?'+options,aligned===m?'(A)':'(B)'],
    ['syntax','Are these brackets balanced? '+openings.join('')+closing.join(''),balanced?'Valid':'Invalid'],
    ['exchange',assignment+'June and Lin trade. Raj and June swap. What does Raj have now?\nOptions:\n(A) key'+n+'.\n(B) key'+(n+2)+'.','(B)']
  ].map(([group,prompt,target])=>({group,i,prompt,target}));
};

// New numerical ranges and formats. Reference temperatures are multiples
// of five degrees Celsius, so no floating point tolerance is needed.
module.exports.measurements=function measurements(i){
  const n=i+3,c=(i-32)*5,f=(i-32)*9+32;
  const feet=37+i;
  const mm=(feet*3048)/10;
  const rounded=Number(mm.toPrecision(3));
  const right=i%2===0?'(B)':'(A)';
  const wrong=rounded+1000;
  return [
    ['cold','What is '+f+' degrees Fahrenheit in Celsius?',c+' Celsius'],
    ['warm','Convert '+c+' °C to °F',f+' °F'],
    ['frequency','Convert '+(n*60)+' rpm to Hz',n+' Hz'],
    ['force','Convert '+(n*100000)+' dynes to N',n+' N'],
    ['pressure','Convert '+(n*760)+' Torr to atmospheres',n+' atmospheres'],
    ['mass','How many pounds are in '+n+' short tons?',(n*2000)+' pounds'],
    ['batch','If 1 tray is 12 rolls, how many rolls are in '+n+' trays?',(n*12)+' rolls'],
    ['rounded','Convert '+feet+' feet to millimeters\nChoices:\n(A) '+(i%2?rounded:wrong)+'.0 mm\n(B) '+(i%2?wrong:rounded)+'.0 mm',right]
  ].map(([group,prompt,target])=>({group,i,prompt,target}));
};

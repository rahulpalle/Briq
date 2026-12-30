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

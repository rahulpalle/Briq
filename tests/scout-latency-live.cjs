// Launch with node tools/scout-local.mjs tests/scout-latency-live.cjs [seed ...].
// Real loopback inference only. The test browser has no remote network access.
// Meeting timings start at the shared question and exclude audio transport.
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {randomInt}=require('node:crypto');
const root=process.cwd();
const {browserTest,turn}=require(join(root,'tests/scout-assessment-browser.cjs'));
const {SCOUT_LOCAL_REASONING_PORT:port,SCOUT_LOCAL_REASONING_KEY:key,SCOUT_LOCAL_PROFILE:profile}=process.env;
if(!port||!key||!profile||process.argv.some(arg=>arg.startsWith('--model=')))throw Error('Use the private Scout model launcher.');
function cases(seed,fresh){
 let value=seed>>>0;
 const next=()=> (value=(Math.imul(value,1664525)+1013904223)>>>0);
 const a=11+next()%48,b=2+next()%12,c=4+next()%12,r=(next()%6+1)*5;
 const rows=fresh?[
 ["calculation","What is ("+a+" - "+b+") × "+c+"? Answer only.",(a-b)*c],
 ["percentage","Decrease "+(a*20)+" by "+r+" percent. Return only the number.",a*(20-r/5)],
 ["algebra","Solve for x: "+b+"x + "+c+" = "+(b*a+c)+". Return only the number.",a],
 ["business","Calculate the monthly price for "+a+" licenses at $"+b+".50 per license per month. Return only the number.",a*(b+.5)],
 ["units","Convert "+a+" minutes and "+b+" seconds to seconds. Return only the number.",a*60+b],
 ["mean","What is the average of "+[a,b,3*c+90-a-b].reverse().join(', ')+"? Answer only.",30+c],
 ["coding","What does Python print? Reply with only the output.\nprint(sum(range("+(b+c*2)+", "+b+", -2)))",c*(b+c+1)],
 ["extraction","Return only the invoice ID from this note. Invoice QT"+(a*100+b)+" arrives on Friday.","QT"+(a*100+b)],
 ["reasoning","Every tool in this box is red. The hammer is in the box and is a tool. Is the hammer red? Reply with only yes or no.","yes"],
 ["writing","Rewrite this in the active voice. Return only the sentence. The "+a+" orders were packed by Jo.","Jo packed the "+a+" orders."],
 ["science","What is the chemical symbol for "+(b%2?'iron':'helium')+"? Give only the symbol.",b%2?'Fe':'He'],
 ["comparison","Which number is smaller: "+a+".08 or "+a+".1? Answer only.",a+".08"]
 ]:[
 ["calculation","What is ("+a+" + "+b+") × "+c+"? Answer only.",(a+b)*c],
 ["percentage","Increase "+(a*20)+" by "+r+"%. Answer only.",a*(20+r/5)],
 ["algebra","Solve for x: "+b+"x + "+a+" = "+(b*c+a)+". Return only the number.",c],
 ["business","What is the annual cost of "+a+" seats at $"+b+" per seat per month? Answer only.",a*b*12],
 ["units","Convert "+a+" hours and "+b+" minutes to minutes. Answer only.",a*60+b],
 ["mean","What is the average of "+[a,b,3*c+90-a-b].join(', ')+"? Answer only.",30+c],
 ["coding","What does Python print? Reply with only the output.\nprint(sum(range("+b+", "+(b+c)+")))",(2*b+c-1)*c/2],
 ["extraction","From this note, return only the project code. Sam will lead project RN"+(a*100+b)+" starting Monday.","RN"+(a*100+b)],
 ["reasoning",b%2?"If all finches are birds and Pip is a finch, is Pip a bird? Reply with only yes or no.":"No squares are circles. Is a square a circle? Reply with only yes or no.",b%2?"yes":"no"],
 ["writing","Rewrite this in the active voice. Return only the sentence. The "+a+" invitations were sent by Maya.","Maya sent the "+a+" invitations."],
 ["science","What is the chemical symbol for "+(b%2?'sodium':'potassium')+"? Give only the symbol.",b%2?'Na':'K'],
 ["comparison","Which value is larger, "+a+".9 or "+a+".15? Answer only.",a+".9"]
 ];return rows.map(([category,prompt,result])=>({category,prompt,expected:String(result)}));
}
function check(row,text){
  const value=String(text??'').replace(/\*\*/g,'').trim();
  if(row.category==='writing')return value===row.expected;
  if(row.category==='reasoning')return value.toLowerCase().replace(/[.!]$/,'')===row.expected;
  if(['science','extraction'].includes(row.category))return value.replace(/\.$/,'')===row.expected;
  const number=value.replace(/[.]$/,'').replace(/^(?:x\s*=\s*|\$)/,'').replace(/ minutes$/,'');
  return /^\d+(?:,\d{3})*(?:\.\d+)?$/.test(number)&&Number(number.replaceAll(',',''))===Number(row.expected);
}
(async()=>{
  const {localReasoning}=await import(join(root,'server/scout/local-reasoning.mjs'));
  const {meetingCalculation}=await import(join(root,'server/meetings/meeting-ask.mjs'));
  const {localMeetingAnswer}=await import(join(root,'server/meetings/scout-room.mjs'));
  const native=global.fetch;let calls=0;
  global.fetch=(url,options)=>{
    if(String(url)==='http://127.0.0.1:'+port+'/v1/chat/completions')calls++;
    return native(url,options);
  };
  const meeting=localMeetingAnswer(localReasoning(port,key));
  const fresh=process.argv.includes('--fresh');
  const seeds=process.argv.slice(2).filter(arg=>arg!=='--fresh').map(Number);
  assert(seeds.every(seed=>Number.isSafeInteger(seed)&&seed>=0&&seed<2**32));
  if(!seeds.length)seeds.push(7193,randomInt(2**32));
  const log=row=>console.log(JSON.stringify(row));
  log({profile,seeds,fresh});
  await browserTest(async open=>{
    for(const seed of seeds)await open(async page=>{
      assert.equal(await page.evaluate(()=>resolvedAssistantModel()),'local');
      for(const [index,row] of cases(seed,fresh).entries()){
        for(let step=0;step<3;step++){
          const mode=['chat','voice','meeting'][(index+step)%3];
          calls=0;
          let text,error;
          const start=performance.now();
          try{
            text=mode==='meeting' ? meetingCalculation(row.prompt)??await meeting({question:row.prompt,signal:AbortSignal.timeout(80000)}) :
              await turn(page,row.prompt,mode==='voice',{requireReply:true});
          }catch(e){error=e.message.slice(0,180)}
          const ms=Math.round(performance.now()-start);
          const ok=!error&&check(row,text);
          log({seed,mode,...row,ms,calls,ok,text,error});
          if(!ok)process.exitCode=1;
        }
      }
    });
  });
})().catch(e=>{console.error(e);process.exitCode=1});

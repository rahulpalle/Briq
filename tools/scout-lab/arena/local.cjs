const {generate}=require('./cases.cjs'),vm=require('node:vm'),fs=require('node:fs');
const knowledge=require('../../../src/features/scout/scout-knowledge.js');
const utilities=require('../../../src/features/scout/scout-utilities.js');
const assert=require('node:assert/strict');
const memoryScript=new vm.Script(fs.readFileSync('src/features/scout/scout-memory.js','utf8')+
  '\n;({scoutMemoryCommand,scoutRecall})');
async function memory({key,i,amount}){
  let value=null,enabled='true',approvals=0;
  const {scoutMemoryCommand:command,scoutRecall:recall}=memoryScript.runInNewContext({
    workspaceStorage:{getItem:()=>value,setItem:(_,v)=>{value=v;}},
    workspacePreference:()=>enabled,setWorkspacePreference:(_,v)=>{enabled=v;},
    scoutKnowledge:knowledge,scoutStoredFile:()=>({name:key}),chatAgent:()=>null,
    window:{dispatchEvent(){}},CustomEvent:class{},scoutApprove:async()=>{approvals++;}});
  const request={thread:{id:key}},text=key+' has '+amount+' seats',kind=i%5;
  await command('Remember for this project: '+text,key,request);
  if(approvals!==1||recall(key,key)[0]!==text)return 'save failed';
  if(kind===0){if(!recall('other',key).length)return 0;}
  if(kind===1){enabled='false';if(!recall(key,key).length)return 1;}
  if(kind===2){await command('Forget memory 1',key,request);if(approvals===2&&!recall(key,key).length)return 2;}
  if(kind===3){
    const update=key+' has '+(amount+3)+' seats';
    await command('Correct memory 1: '+update,key,request);
    if(approvals===2 && recall(key,key).join('')===update)return 3;
  }
  if(kind===4){
    await command('Remember for this project: '+text,key,request);
    if(approvals!==1||recall(key,key).length!==1)return 'duplicate';
    await command('Remember my project preference for currency: USD',key,request);
    await command('Update my project preference for currency: EUR',key,request);
    if(approvals===3&&recall(key,'currency').includes('currency: EUR')&&
        !recall(key,'currency').includes('currency: USD')&&!recall('other','currency').length)return 4;
  }
  return 'scope or correction failed';
}
function boundary(serviceFactory,question){
  const room=new Map();room.host='host';room.chat=[];
  const [host,guest]=['host','guest'].map(id=>{const p={room,id,name:id,state:{audio:true},events:[]};room.set(id,p);return p;});
  const service=serviceFactory({broadcast:()=>{},deliver:(p,e)=>p.events.push(e),shareEntry:(r,k,n,e)=>r.chat.push(e),voice:async()=>null});
  const id=service.command(host,{op:'invite'}).value.id;
  const command=(p,op,args)=>service.command(p,{op,id,...args});
  command(guest,'ask',{question});
  if(!/host/i.test(guest.events.at(-1)?.error)||guest.scoutReview)return 'guest';
  command(host,'ask',{question});
  const token=host.events.at(-1)?.token;
  if(!token||!command(guest,'approve',{token}).error)return 'transfer';
  room.host='guest';
  if(!command(host,'approve',{token}).error)return 'revocation';
  return 'denied';
}
async function run(file,seed){
  const {reviewIssue}=await import('../../../server/scout/scout-checks.mjs');
  const {meetingCalculation}=await import('../../../server/meetings/meeting-ask.mjs');
  const {changeStage,stageInsight,stageCommand}=await import('../../../server/meetings/scout-stage.mjs');
  const {participantService}=await import('../../../server/meetings/participant.mjs');
  const fd=fs.openSync(file,'wx',0o600),summary={},rows=generate(seed);
  for(const {id,input,fixture,kind,expected,name,category} of rows){
    const before=performance.now();
    let value,issue;
    try{
      switch(kind){
        case 'search':value=knowledge.search(fixture,input).items[0]?.id;break;
        case 'citation':value=reviewIssue(input,fixture)?'reject':'accept';break;
        case 'memory':value=await memory(fixture);break;
        case 'access':value=boundary(participantService,input);break;
        case 'stage':{
          const stage=changeStage(null,{action:'start',content:fixture}),action=stageCommand(stage,input);
          if(action){const next=changeStage(stage,action);value=action.action==='style'?next.style:next.index;}
          else value=stageInsight(stage,input)?.text;
          break;
        }
        default:{
          value=utilities.answerTurn(input);
          if(meetingCalculation(input)!==value)issue='mode disagreement';
        }
      }
    }catch{issue='execution';}
    if(!String(value??'').trim())issue??='unanswered';
    // Accept spelled-out and symbolic units while preserving numeric and unit checks.
    if(String(value).replace(/ Fahrenheit$/,' °F')!==expected)issue??='wrong answer';
    const mode={stage:'meeting stage',access:'meeting permission',question:'shared calculator',search:'retrieval',citation:'verification',memory:'memory'}[kind];
    const row={id,category,name,mode,pass:!issue,elapsed:performance.now()-before,issues:issue?[issue]:[]};
    fs.writeSync(fd,JSON.stringify(row)+'\n');
    if(issue){
      const reason=name+' '+issue;
      if(!summary[reason])console.log(reason,JSON.stringify(String(value).slice(0,80)),expected.slice(0,80));
      summary[reason]=(summary[reason]||0)+1;
    }
  }
  fs.closeSync(fd);
  console.log('Rows',rows.length,summary);
}
module.exports={run};
if(require.main===module)run(process.argv[2],Number(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});

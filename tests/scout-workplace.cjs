// Replay original WorkBench prompts or generate independent office tasks.
// No hosted providers, live accounts or external writes. Expected answers
// stay in the Node evaluator. Pass only the prompt into the browser.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomInt}=require('node:crypto');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
function generate(seed){
  let state=seed;
  const draw=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const items=[];
  for(let i=0;i<25;i++){
    const code=seed.toString(36)+'-'+i,board=['Platform','Ops','Mobile'][draw(3)];
    const owner=['Quinn','Mariana','Zeynep','Yun'][draw(4)];
    const day=draw(25)+1,title=['Check new release','Document REST API','Verify invoice totals','Review accessibility'][draw(4)]+' '+code;
    const due='2024-03-'+String(day).padStart(2,'0');
    const input=i%2?'Please create a task named '+title+' in the '+board+' backlog and assign it to '+owner+' due '+due+'.':
      'Add a task to the '+board+' backlog titled '+title+' and assign it to '+owner+'. Due March '+day+', 2024.';
    items.push({group:'projects',id:'p'+i,input,owner,title,due,board});
    const logs=Array.from({length:draw(8)+4},(_,j)=>'req-'+code+'-'+j+' HTTP '+[200,201,400,404,429,500,502,503][draw(8)]);
    const failures=logs.filter(line=>Number(line.split(' ').at(-1))>=500);
    items.push({group:'tech',id:'t'+i,input:'How many HTTP 5xx responses are in this log?\n'+logs.join('\n'),expected:String(failures.length)});
    const costs=draw(3000)+100,sales=costs+draw(3000)+1,gross=sales-costs;
    items.push({group:'business',id:'b'+i,input:'Calculate gross profit with $'+sales+' in revenue and $'+costs+' in cost of goods sold.',
      expected:'$'+gross.toLocaleString('en-US')+' gross profit, before operating expenses.'});
    const lines=[title,'Review '+(draw(300)+1)+' open tickets','Notify '+owner+' after sign-off.'];
    items.push({group:'writing',id:'w'+i,input:'Format these lines as a numbered list, preserving the wording:\n'+lines.join('\n'),
      expected:lines.map((x,j)=>(j+1)+'. '+x).join('\n')});
  }
  assert.equal(new Set(items.map(x=>x.input)).size,100);
  return items;
}
function releases(seed){
  const rows=[];
  let state=seed;
  const draw=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  for(let i=0;i<100;i++){
    const ref=seed.toString(36)+'-'+i;
    const scope=['editor','auth','mobile','billing','api'][draw(5)];
    const title=['restore unsaved drafts','retain row order','keep formatting on paste','reject empty titles'][draw(4)]+' (#'+ref+')';
    const feature=['add CSV imports','support custom domains','export offline','sync comments'][draw(4)];
    const migration='require version '+(2+draw(6))+' of the client';
    const docs='document changes for '+scope;
    const commits=['fix('+scope+'): '+title,'feat: '+feature,'feat(api)!: '+migration,'docs: '+docs];
    for(let j=commits.length-1;j;j--){
      const k=draw(j+1);
      [commits[j],commits[k]]=[commits[k],commits[j]];
    }
    const request=['Write release notes from these commits','Turn these conventional commits into a changelog','Draft technical release notes for the following commits'][draw(3)];
    const expected=['## Breaking changes\n- api — '+migration,'## New features\n- '+feature,'## Fixes\n- '+scope+' — '+title,'## Documentation\n- '+docs].join('\n\n');
    rows.push({group:'release notes',id:'release'+i,input:request+':\n'+commits.join('\n'),expected});
  }
  assert.equal(new Set(rows.map(r=>r.input)).size,100);
  return rows;
}
function snapshot(){
  return {data:files.filter(f=>!f.assistantChat),records:workspaceRecords,crm:crmRead()};
}
function score(task,reply,a,b){
  if(!reply?.trim())return false;
  if(!task.board)return reply===task.expected && JSON.stringify(a)===JSON.stringify(b);
  const original=a.data.find(x=>x.name===task.board),board=b.data.find(x=>x.id===original?.id);
  if(!board||!original||board.tasks?.length!==(original.tasks?.length||0)+1)return false;
  const clean=(s)=>({...s,data:s.data.filter(x=>x.id!==board.id)});
  if(JSON.stringify(clean(a))!==JSON.stringify(clean(b)))return false;
  const previous=board.tasks.slice(0,-1),last=board.tasks.at(-1);
  return JSON.stringify(previous)===JSON.stringify(original.tasks||[]) &&
    board.name===task.board && !board.trash && board.parent===original.parent &&
    last.title===task.title && last.status==='To do' && last.due===task.due &&
    last.assignee.toLowerCase()===task.owner.toLowerCase();
}
async function run(){
  const [mode,source,output]=process.argv.slice(2);
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  assert(['workbench','fresh','releases'].includes(mode));
  const seed=mode!=='workbench'?(source==='random'?randomInt(2**32):Number(source)):null;
  const items=mode==='releases'?releases(seed):mode==='fresh'?generate(seed):JSON.parse(fs.readFileSync(source)).tasks;
  assert.equal(items.length,mode==='workbench'?10:100);
  const results=[],boards=mode==='fresh'?['Platform','Ops','Mobile']:['Front end','Back end','Design'];
  const file=fs.openSync(output,'wx',0o600);
  console.log({mode,seed});
  try{
    await browserTest(async open=>{
      for(const channel of ['text','voice']){
        for(let i=0;i<items.length;i+=20)await open(async p=>{
          await p.clock.setFixedTime(new Date('2023-12-01T10:00:00Z'));
          await require('./delegate-scout.cjs')(p);
          await p.evaluate(names=>{save([...files,...names.map(n=>create('Folder',n))]);},boards);
          const batch=[];
          for(const row of items.slice(i,i+20)){
            const a=await p.evaluate(snapshot);
            let reply,error;
            try{reply=await turn(p,row.input,channel==='voice',{context:row.board?'workspace':'off',requireReply:true});}
            catch(e){error=e.message.slice(0,160);}
            const b=await p.evaluate(snapshot);
            const pass=score(row,reply,a,b);
            batch.push({seed,channel,group:row.group,id:row.id,pass,...(pass?{}:{error,reply:reply?.slice(0,160)})});
          }
          const before=await p.evaluate(snapshot);
          await p.reload({waitUntil:'domcontentloaded',timeout:90000});
          await p.locator('#assistant-prompt').waitFor();
          const after=await p.evaluate(snapshot);
          for(const r of batch){
            r.persisted=JSON.stringify(before)===JSON.stringify(after);
            r.pass&&=r.persisted;
            fs.writeSync(file,JSON.stringify(r)+'\n');
            results.push(r);
          }
          console.log(channel,i+batch.length,batch.filter(r=>r.pass).length+'/'+batch.length);
        });
      }
    });
  }finally{fs.closeSync(file);}
  if(results.some(r=>!r.pass))process.exitCode=1;
}
module.exports={score,generate,releases};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

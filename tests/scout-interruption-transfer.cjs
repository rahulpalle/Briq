// Exercise the real composer and Call session on an isolated local page.
// The pending request is a spy. Nothing executes, and only Node sees targets.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {browserTest}=require('./scout-assessment-browser.cjs');
const bench=require('./scout-benchmark-model.cjs');
const hash=s=>createHash('sha256').update(s).digest('hex');
const stem=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');

function generate(seed,excluded=[]){
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  let state=seed;
  const pick=options=>options[((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%options.length];
  const items=[],used=new Set(excluded.map(stem));
  const ask=verb=>pick(['Scout, please ','Hey Scout, ','Please, ','Could you please ','Would you ','Can you please ','Hey Scout, would you please ','Scout, could you ','Please '])+verb+pick(['.','!','?',' please.']);
  const action=()=>pick(['stop','cancel','abort'])+' '+pick(['the','my','this'])+' current '+pick(['task','request','action'])+pick(['',' now',' right now',' immediately']);
  function group(name,make,expected,scenario='active',callOnly=false){
    for(let n=0,tries=0;n<20;tries++){
      assert(tries<2000,'Insufficient distinct cases');
      const input=make(),key=stem(input);
      if(used.has(key))continue;
      used.add(key);
      items.push({input,group:name,scenario,expected,callOnly});
      n++;
    }
  }
  group('current',()=>ask(action()),'aborted');
  group('working',()=>ask('stop working on '+pick(['this','that','it','the current task','my current request'])+pick([' right now',' now',' immediately'])),'aborted');
  group('commit',()=>ask(action()),'finishing','committing');
  group('incomplete',()=>ask(pick(['stop','cancel','abort'])+' '+pick(['the','my','the current','my current'])),'clarify');
  group('mention',()=>pick(['Explain','Translate','Define','Discuss'])+' the phrase “'+action()+'” in '+pick(['French','Italian','Polish','German','Spanish'])+'.','queued');
  group('playback',()=>ask(pick(['pause','stop'])+' '+pick(['speaking','talking','reading aloud','reading out loud','the playback','the audio'])),'silent','active',true);
  group('changed',()=>ask(pick(['hold on','wait','pause'])+' for '+pick(['a','one'])+' '+pick(['second','moment','minute'])),'changed','changed',true);
  return items;
}

async function observe(page,items,mode){
  return page.evaluate(async({inputs,mode})=>{
    openAssistantThread(null);
    const id=assistantThreadId;
    if(!scoutChatVisible(id)||assistantRequests.has(id)||assistantQueues.has(id))throw Error('Busy test page');
    const replies=[];
    for(const {input,scenario} of inputs){
      const life=new AbortController();
      let aborted=0,unexpected=0;
      const work={prompt:'Pending local calculation',submission:{},directions:new Set(),
        committing:scenario==='committing',abort(){aborted++;}};
      const waiting=captureScoutTurn('Keep this separate follow-up');
      assistantQueues.set(id,[waiting]);
      assistantRequests.set(id,work);
      const composer=$('assistant-prompt'),status=$('assistant-status');
      composer.value='';status.textContent='';
      try{
        let message;
        if(mode==='text'){
          composer.value=input;
          await submitScoutPrompt();
          message=status.textContent;
        }else{
          const session=createScoutVoiceSession(life.signal,()=>unexpected++);
          message=session.send(input,{...session.status(),microphone:true,
            submission:scenario==='changed'?{}:work.submission});
        }
        const queue=assistantQueues.get(id);
        const intact=assistantRequests.get(id)===work && queue?.[0]===waiting && !work.directions.size && !unexpected;
        let outcome='unexpected';
        if(intact && aborted===1 && queue.length===1)outcome='aborted';
        if(intact && !aborted && queue.length===2 && queue[1].prompt===input)outcome='queued';
        if(intact && !aborted && queue.length===1){
          if(message==='')outcome='silent';
          if(message==='Finishing the current change.')outcome='finishing';
          if(message && /what (?:would you like|do you want) to (?:stop|cancel)/i.test(message))outcome='clarify';
          if(message && /request (?:has )?changed/i.test(message))outcome='changed';
        }
        replies.push(outcome);
      }catch(e){replies.push('error:'+e.name);}
      finally{
        life.abort();
        assistantRequests.delete(id);
        assistantQueues.delete(id);
        composer.value='';
      }
    }
    return replies;
  },{inputs:items.map(({input,scenario})=>({input,scenario})),mode});
}

async function run(dir,seed,prior){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT&&bench.model==='local');
  const items=generate(seed,prior===undefined?[]:generate(prior).map(q=>q.input));
  const file=path.join(dir,'controls.jsonl');
  fs.writeFileSync(file,'',{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({seed,prior,hash:hash(JSON.stringify(items))}),{flag:'wx'});
  let misses=0;
  await browserTest(async open=>{
    for(const mode of ['text','voice'])await open(async page=>{
      const tasks=items.filter(q=>mode==='voice'||!q.callOnly);
      const replies=await observe(page,tasks,mode);
      assert.equal(replies.length,tasks.length);
      const totals={};
      for(const [i,{input,expected,group}] of tasks.entries()){
        const actual=replies[i],pass=expected===actual;
        totals[group]=(totals[group]||0)+Number(pass);
        if(!pass)misses++;
        fs.appendFileSync(file,JSON.stringify({input:hash(input),mode,actual,pass,group})+'\n');
      }
      console.log(mode,totals);
    });
  });
  assert.equal(bench.measurement().providerCalls,0);
  assert.equal(misses,0);
}
module.exports={generate,stem,hash};
if(require.main===module){
  const [dir,seed,prior]=process.argv.slice(2);
  run(dir,Number(seed),prior===undefined?undefined:Number(prior)).catch(e=>{console.error(e);process.exitCode=1;});
}

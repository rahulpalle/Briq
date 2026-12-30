// The browser receives only the input and supplied history. Scoring happens
// outside the browser after both independent entry points finish.
const {browserTest,turn}=require('../../tests/scout-assessment-browser.cjs');
const assert=require('node:assert/strict');
const rows=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
assert.equal(rows.length,48);
assert(process.env.SCOUT_LOCAL_REASONING_PORT && process.env.SCOUT_LOCAL_REASONING_KEY);
assert.equal(require('../../tests/scout-benchmark-model.cjs').model,'local');
browserTest(async open=>{
  for(let i=0;i<rows.length;i+=8)await open(async page=>{
    const statuses=[];
    page.on('response',r=>{if(new URL(r.url()).pathname==='/api/assistant/reason')statuses.push(r.status());});
    for(const row of rows.slice(i,i+8)){
      for(const mode of ['text','voice']){
        await page.evaluate(prefix=>{
          setWorkspacePreference('assistantContext','off');
          openAssistantThread(null);
          if(!prefix.length)return;
          const thread={...create('Chat','Local replay'),id:assistantThreadId,assistantChat:true,content:[],parent:null};
          for(let j=0;j<prefix.length;j+=2){
            const id=crypto.randomUUID();
            thread.content.push({id,role:'user',text:prefix[j],at:Date.now(),scopeId:'current',links:[]},
              {id:crypto.randomUUID(),role:'assistant',text:prefix[j+1],at:Date.now(),replyTo:id,localExchange:'off',links:[]});
          }
          if(!save([...files,thread]))throw Error('Cannot persist supplied history');
          const history=scoutLocalHistory({thread:assistantConversation(),scopeMode:'off',scopeProject:'current'});
          if(history.length!==prefix.length || history.some((m,k)=>m.content!==prefix[k]))throw Error('Prefix mismatch');
        },row.prefix);
        const started=Date.now();
        let answer='',error;
        try{answer=await turn(page,row.prompt,mode==='voice',{followUp:true});}
        catch(e){error=e.message;}
        console.log(JSON.stringify({...row,mode,answer,error,statuses:statuses.splice(0),ms:Date.now()-started}));
      }
    }
  });
}).catch(e=>{console.error(e);process.exitCode=2;});

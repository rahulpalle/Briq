// Real script loading, saved-material approval boundary and scoped memory ranking.
// Storage and archive are disposable and disconnected from external services.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');

browserTest(async open=>{
  for(const voice of [false,true]){
    await open(async page=>{
      const result=await page.evaluate(async()=>{
        const text='The approved elevator limit is 84.75 kg.';
        const entries=[{name:'Jun',text},{name:'Pat',text:'Discarded suggestion.',scoutPrompt:true},
          ...Array.from({length:50},()=>({name:'Ari',text:'Discuss priorities before assigning the design work.'}))];
        const question='What is the approved elevator limit?';
        setWorkspacePreference('assistantMemory','true');
        workspaceStorage.setItem('synchronous.scoutMemories',JSON.stringify([
          {text:'Follow up on artwork'},{text,project:'team'},{text:'Not on this project',project:'another'},
          {text:'Other agent',agentId:'another'},{text:'Expired',expires:1}]));
        return {trees:scoutPassageModel.trees.length,recall:scoutRecall('team',question,'mine'),
          highlights:scoutEvidence.highlights(entries,question)};
      });
      assert.equal(result.trees,64);
      assert.deepEqual(result.recall,['The approved elevator limit is 84.75 kg.','Follow up on artwork']);
      assert.match(result.highlights,/Jun · The approved elevator limit is 84\.75 kg/);
      assert.doesNotMatch(result.highlights,/Discarded/);
      const q='Order 35 tables. Actually, order 6 tables for each of 9 groups plus two extra tables. How many tables are needed?';
      const reply=await turn(page,q,voice,{requireReply:true});
      assert.equal(reply.trim(),'56');
      const removal='A ledger has 55 entries, remove P2 entries then merge eight identical entries into one. How many entries remain?';
      const clarification=await turn(page,removal,voice,{requireReply:true});
      assert.match(clarification,/How many entries should be removed/);
      console.log('PASS',voice?'Call':'Chat','loaded selector, scoped storage and corrected quantities');
    });
  }
}).catch(e=>{console.error(e);process.exitCode=1;});

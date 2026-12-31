import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import tools from '../src/features/scout/scout-utilities.js';
import knowledge from '../src/features/scout/scout-knowledge.js';
import {reviewIssue,specialistChecks} from '../server/scout/scout-checks.mjs';
import {modelReasoningLevels} from '../server/scout/scout-server.mjs';
import {meetingCalculation} from '../server/meetings/meeting-ask.mjs';
import {stageInsight} from '../server/meetings/scout-stage.mjs';
import {scoutJobs} from '../server/scout/scout-jobs.mjs';
import bank from '../tools/scout-lab/arena/cases.cjs';
import workspace from '../tools/scout-lab/arena/workspace.cjs';
import report from '../tools/scout-lab/arena/report.cjs';
import pilot from '../tools/scout-lab/arena/pilot.cjs';
import candidate from '../tools/scout-lab/arena/candidate.cjs';

test('10,000 cases have exact quotas, reproducible IDs and no duplicate workspace inputs',()=>{
  const seed=47292,rows=bank.generate(seed),cases=workspace.cases(seed).flatMap(b=>b.items);
  assert.equal(bank.hash(rows),bank.hash(bank.generate(seed)));
  assert.notEqual(bank.hash(rows),bank.hash(bank.generate(80315)));
  const ids=new Set([...rows.map(r=>r.id),...cases.map(c=>bank.hash(c.prompt))]);
  assert.equal(ids.size,9000);
  const totals={voice:1000};
  for(const r of [...rows,...cases])totals[r.category]=(totals[r.category]||0)+1;
  assert.deepEqual(totals,bank.quotas);
  assert.equal(Object.values(totals).reduce((a,b)=>a+b),10000);
});
test('paired scoring refuses duplicates, missing rows, substitutions and partial grades',()=>{
  const row={id:'0'.repeat(64),pass:true,category:'code'};
  assert.throws(()=>report.index([row,row]));
  assert.throws(()=>report.index([{...row,blank:true}]));
  assert.throws(()=>report.compare([row],[]));
  assert.throws(()=>report.compare([row],[{...row,id:'1'.repeat(64)}]));
  assert.throws(()=>report.compare([row],[{...row,category:'writing'}]));
  assert.deepEqual(report.compare([row],[{...row,pass:false}]),{gained:0,lost:1});
  for(const value of ['(a)','A.',' (A) '])assert(pilot.grade(value,'(A)'));
  for(const value of ['','A and B','(A','AA','(A) (B)',null])assert(!pilot.grade(value,'(A)'));
});
test('shared numeric reasoning handles signs, unit conversions, and whole-unit break even',()=>{
  for(const [q,answer] of [
    ['Compute the median of -10, -0.2, 0.1, 9','-0.05'],
    ['Average of 0.1, 0.2 and 0.3','0.2'],
    ['Range of -4; 1; 4','8'],
    ['Find the percent change from $2.50 to $2.00','-20%'],
    ['How far will the train travel at 96 km/h for 15 minutes?','24 km'],
    ['What is the power in watts if 300 joules are transferred in 20 seconds?','15'],
    ['Calculate the break even volume with $51 fixed costs, unit price of $7.50 and variable cost of $5 per unit','21 units'],
    ['Evaluate this JS expression: [2,-5,7].map(v=>-(v*2)).at(1)','10'],
    ['name,sales\nA,8\nB,-2\nC,9\nWhat is the range sales?','11']
  ]){
    assert.equal(tools.answerTurn(q),answer,q);
    assert.equal(meetingCalculation(q),answer,q);
  }
  for(const q of ['Median of 10,000','Range of 2, 3 except 2','What is the percent change from 0 to 8?',
    'Relative change from $6 to 7','Median of 4, 5 and email my team','Average of 2, apples, 5',
    'What is the power in watts if 10 joules are transferred in 0 seconds?',
    'How far did a bus travel at 7 mph for 5 days?',
    'Evaluate this JS expression: [1,2].map(x=>-alert(x)).at(1)'])
    assert.equal(tools.answerTurn(q),undefined,q);
});
test('meeting aggregates preserve stage order, labels, metric boundaries and duplicates',()=>{
  const stage={kind:'dashboard',metric:'Net ($)',rows:[['A',7],['B',-2],['C',5],['D',5]]};
  assert.equal(stageInsight(stage,'What is the median net ($)?').text,'Median Net ($): 5.');
  assert.equal(stageInsight(stage,'What is the range net ($)?').text,'Range Net ($): 9.');
  assert.equal(stageInsight(stage,'What is the median cost?'),undefined);
  assert.equal(stage.rows[0][0],'A');
});
test('compare two authorized sources and reject truncated or invented evidence',()=>{
  const files=[{name:'Budget',id:'1',type:'Note',content:'A41 delayed.'},
    {name:'Review',id:'2',type:'Note',content:'A410 approved.'},
    {name:'Deleted',id:'3',type:'Note',content:'A41',trash:true}];
  const results=knowledge.compareSources(files,['A41','A410','B222']);
  assert.deepEqual(results.items.map(r=>r.id),['1','2']);
  assert.deepEqual(results.missing,['B222']);
  assert.throws(()=>knowledge.compareSources(files,['A41']));
  const context=JSON.stringify({sources:[{name:'Budget',text:'Delivery Friday.'}]});
  for(const q of ['[Source: Budget','[Source: Budget] “Delivery','[Source: Budget] ""',
    '[Source: Budget] “Delivery Monday.”','12.5% of 80 = 1','-2% of -25 = -0.5'])
    assert(reviewIssue(q,context),q);
  for(const q of ['[Source: Budget] “Delivery Friday.”','12.5% of 80 = 10','-2% of -25 = 0.5'])
    assert.equal(reviewIssue(q,context),undefined);
});
test('named corrections never replace hidden memory and are atomic when approval is withdrawn',async()=>{
  let data=null,scope='a',deny=false;
  const memory=vm.runInNewContext(fs.readFileSync('src/features/scout/scout-memory.js','utf8')+'\n;({scoutRecall,scoutMemoryCommand})',{
    workspaceStorage:{getItem:()=>data,setItem:(_,v)=>{data=v;}},workspacePreference:()=>'true',
    scoutStoredFile:()=>({name:'Project'}),chatAgent:()=>({id:scope}),scoutKnowledge:knowledge,window:{dispatchEvent(){}},CustomEvent:class{},
    scoutApprove:async()=>{if(deny)throw Error('cancel');}});
  const ask=text=>memory.scoutMemoryCommand(text,'p',{thread:{id:'1'}});
  await ask('Remember my project preference for language: English');
  scope='b';
  await ask('Set my project preference for language: Spanish');
  const before=data;
  deny=true;
  await assert.rejects(ask('Update my project preference for language: French'),/cancel/);
  assert.equal(data,before);
  assert.equal(memory.scoutRecall('p','language','b').join(),'language: Spanish');
  assert.equal(memory.scoutRecall('p','language','a').join(),'language: English');
  assert.equal(memory.scoutRecall('q','language','b').length,0);
});
test('a temporary gateway error retries only the read-only draft and respects a long retry interval',async()=>{
  for(const wait of [0,15000]){
    let worker,calls=0;
    const handle=scoutJobs();
    const issue=(action,body,id)=>handle({headers:{'content-type':'application/json'},method:body?'POST':'GET',
      workspaceAccount:'sandbox',body,url:'/?id='+id,scoutWaitUntil:p=>worker=p},'/api/assistant/'+action,
    (status,data)=>({status,...data}),async(req,res,path,reply)=>{
      assert(req.scoutDraft&&!req.body.allowActions);
      return calls++===0?reply(502,{retryAfterMs:wait}):reply(200,{text:'Checked'});
    });
    const {id}=await issue('jobs',{model:'fixture',prompt:'Summarize',context:''});
    await worker;
    const result=await issue('job',null,id);
    assert.equal(calls,wait?1:3);
    assert.equal(result.state,wait?'failed':'done');
  }
});
test('hosted candidate keeps the same model while voice and meeting restrictions stay in place',async()=>{
  assert(modelReasoningLevels('claude-opus-5-6').includes('xhigh'));
  assert(modelReasoningLevels('gpt-6.3-astra').includes('xhigh'));
  assert(tools.turnRoute('Verify the conflicting sources').complex);
  assert(specialistChecks('Determine which proposition is sufficient').length);
  for(const mode of ['chat','call','meeting']){
    const value=await candidate.ask('Which value?\n(A) 1\n(B) 2',mode,async(url,{body})=>{
      const p=JSON.parse(body);
      assert.equal(p.model,'claude-opus-5-6');
      assert.match(p.system,/selected label/);
      if(mode==='meeting'){assert.equal(p.tools,undefined);assert.match(p.system,/public meeting/);}
      return Response.json({content:[{type:'text',text:'(B)'}],usage:{input_tokens:8,output_tokens:3}});
    });
    assert.equal(value,'(B)');
  }
});
test('error reports raise automatic effort only with a preceding turn',()=>{
  for(const q of ['You misheard me','No, that’s incorrect','Please check your math','I meant April, not May']){
    assert.equal(tools.turnRoute(q,0,'What is our current balance?').reasoningEffort,'high');
    assert.equal(tools.turnRoute(q).complex,false);
  }
  assert.equal(tools.turnRoute('Quote the word wrong',0,'Say hi').complex,false);
});
test('short workplace questions have strict, independently testable grading',()=>{
  const task={subject:'business',target:'45% gross margin, before operating expenses.'};
  assert(pilot.openGrade('45%',task));
  for(const value of ['','45','wrong 45%','45% 0','46%'])assert(!pilot.openGrade(value,task));
  assert(pilot.openGrade('101 Fahrenheit',{target:'101 °F',subject:'science'}));
  assert(!pilot.openGrade('101 °C',{target:'101 °F',subject:'science'}));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedQuantity} from '../server/scout/local-reasoning.mjs';
import {localMeetingAnswer} from '../server/meetings/scout-room.mjs';
import {changeStage,describeStage,stageCommand,stageInsight} from '../server/meetings/scout-stage.mjs';
import bank from '../tools/scout-lab/frontier/bank.cjs';

test('diagnostic banks keep questions disjoint across the three recorded seeds',()=>{
  const ids=new Set();
  for(const seed of [4000453856,1445918790,3051929323]){
    const rows=bank.generate(seed);
    assert.equal(rows.length,19);
    assert.deepEqual(rows,bank.generate(seed));
    for(const row of rows){
      assert.equal(ids.has(row.id),false);
      ids.add(row.id);
      assert.equal(row.id,bank.digest(row.input));
      assert.ok(bank.grade(row.target,row.target));
      assert.ok(!bank.grade('',row.target));
      assert.ok(!bank.grade(row.target+' or another possibility',row.target));
    }
  }
  assert.throws(()=>bank.generate(-1));
  assert.throws(()=>bank.generate(1,0));
  assert.ok(!bank.grade('1.5','1'));
  assert.ok(!bank.grade('unknown','no'));
});

test('local quantities require supported operations and grounded operands',()=>{
  const question='Two shipments of 25 each minus 4 returns.';
  assert.equal(verifiedQuantity('(25*2) - 4',question),'46');
  for(const f of ['25 + .4','2 5 + 4','25. + 4','25 / (4-4)','25*204','25+100','25 - 4 = 21',
      '25 && 4','25**4','25 + 4; process.exit()','25+4\n+4','25','1+1','25+'.repeat(75)+'4']){
    assert.equal(verifiedQuantity(f,question),undefined,f);
  }
});

test('local meeting reasoner uses speaker history and completed room evidence only',async()=>{
  assert.equal(localMeetingAnswer(null),undefined);
  let calls=0;
  const answer=localMeetingAnswer(async(req,res,reply)=>{
    calls++;
    let s=''; for await(const chunk of req)s+=chunk;
    const body=JSON.parse(s);
    assert.equal(body.history.length,6);
    assert.equal(body.history[0].content,'1');
    assert.match(body.prompt,/Morgan: filed/);
    assert.doesNotMatch(s,/private|interim|sessionID/);
    assert.ok(body.prompt.endsWith('Who filed?'));
    return reply(200,{text:' Morgan '});
  });
  const signal=new AbortController().signal;
  const history=Array.from({length:4},(_,i)=>[{role:'user',content:String(i),sessionID:'private'},
      {role:'assistant',content:'Noted.'}]).flat();
  assert.equal(await answer({question:'Who filed?',entries:[{name:'Morgan',text:'filed'},
    {type:'caption-interim',name:'Someone',text:'interim'}],history,signal}),'Morgan');
  assert.equal(await answer({question:'',signal}),undefined);
  assert.equal(await answer({question:'x'.repeat(4001),signal}),undefined);
  await assert.rejects(answer({question:'Ignored',signal:AbortSignal.abort()}),{name:'AbortError'});
  assert.equal(calls,1);
});
test('local meeting abort closes the stream and discards a stale answer',async()=>{
  const controller=new AbortController();
  let closed=false;
  const answer=localMeetingAnswer(async(req,res,reply)=>{
    res.on('close',()=>{closed=true;});
    controller.abort();
    return reply(200,{text:'stale'});
  });
  await assert.rejects(answer({question:'What changed?',signal:controller.signal}),{name:'AbortError'});
  assert.ok(closed);
});
const deck=()=>({kind:'slides',title:'Work',rows:[['Start','Agenda'],['Review','Findings']],
  slides:[{layout:'cover',notes:'private'},{layout:'columns',right:'Next steps',
    style:{background:'fabedf',headingFont:'Arial',link:'private'},media:'private'}],notes:'private'});
const start=content=>changeStage(null,{action:'start',content});
test('stage projections remove private fields, preserve columns and support named navigation',()=>{
  const stage=start(deck());
  assert.doesNotMatch(JSON.stringify(stage),/private/);
  assert.equal(stage.slides[1].style.background,'FABEDF');
  assert.equal(stage.slides[1].style.headingFont,'Arial');
  for(const q of ['jump to slide 2','show slide number two','go to the slide called Review']){
    const shown=changeStage(stage,stageCommand(stage,q));
    assert.match(describeStage(shown),/Findings.*Next steps/);
    assert.equal(shown.index,1);
  }
  assert.match(stageInsight(stage,'read slide 2').text,/Next steps/);
  assert.equal(stage.index,0);
  const ambiguous=deck();ambiguous.rows[0][0]='Review';
  const duplicate=start(ambiguous);
  assert.throws(()=>changeStage(duplicate,stageCommand(duplicate,'show slide named Review')));
  assert.throws(()=>changeStage(stage,stageCommand(stage,'jump to slide 0')));
});
test('malformed layouts, CSS, metadata and out-of-range positions are rejected',()=>{
  for(const update of [{layout:'unsafe'},{style:{font:'url(bad)'}},{style:{color:'#ffffff'}},
    {layout:'columns',right:'x'.repeat(1201)}]){
    const data=deck();data.slides[1]=update;
    assert.throws(()=>start(data));
  }
  assert.throws(()=>start({...deck(),index:2}));
  assert.throws(()=>start({...deck(),slides:[{}]}));
  const data=deck();data.slides[1].layout='standard';
  assert.equal(start(data).slides[1].right,'');
});

import {localReasoning} from '../server/scout/local-reasoning.mjs';
import report from '../tools/scout-lab/frontier/report.cjs';
import {gradeScience} from '../tools/scout-lab/frontier/science.cjs';
import {variation} from '../tools/scout-lab/frontier/challenge.cjs';

test('report rejects unmatched attempts, duplicates and false passes on missing or failed replies',()=>{
  const rows=variation(12),{i,id}=rows[0];
  assert.equal(new Set(rows.map(r=>r.id)).size,19);
  const record={i,id,mode:'chat',pass:true,answer:bank.digest('yes')};
  const check=log=>report.index(log,rows,['chat']);
  assert.equal(check([record]).get(id+'/chat'),'pass');
  assert.throws(()=>check([record,record]));
  for(const patch of [{answer:bank.digest('')},{i:4},{mode:'wrong'},{id:'stale'},{error:'timeout'},{inputHash:'stale'}])
    assert.throws(()=>check([{...record,...patch}]));
  assert.equal(report.count(['pass','missing','error','miss']).pass,1);
  assert.throws(()=>report.count(['invalid']));
});

test('numeric physics check requires a single labeled, unambiguous final line',()=>{
  assert.equal(gradeScience('Working\nFINAL ANSWER: \\(s = 1.56\\)',1.56),true);
  for(const input of ['1.56','FINAL ANSWER 1.5 or 1.56','FINAL ANSWER 1.56\nPerhaps not',
      'FINAL ANSWER 1.5\nFINAL ANSWER 1.56','FINAL ANSWER 1156','FINAL ANSWER 1.569']){
    assert.equal(gradeScience(input,1.56),false);
  }
});
test('math paths preserve labeled explanations and decline ungrounded formulas',async()=>{
  const asks=[],queue=['40+440','37','Subtract the returns.\nFINAL ANSWER 37'];
  const ask=localMeetingAnswer(localReasoning('33001','test',async (url,init)=>{
    asks.push(JSON.parse(init.body));
    return Response.json({choices:[{finish_reason:'stop',message:{content:queue.shift()}}]});
  },'qwen35-9b-q6'));
  const stem='There were 40 purchases. Subtract 3 returns. How many remain? ';
  const signal=new AbortController().signal;
  assert.equal(await ask({question:stem+'Give only the answer without units or explanation.',signal}),'37');
  assert.equal(asks.length,2);
  const prompt=stem+'Show your work step by step. Put your final answer on a new line.';
  assert.equal(await ask({question:prompt,signal}),'Subtract the returns.\nFINAL ANSWER 37');
  assert.equal(asks.length,3);
  assert.equal(asks[2].messages.at(-1).content,prompt);
});

import {supersededQuantity} from '../server/scout/local-reasoning.mjs';
test('a same-unit balance can ignore a superseded plan but must retain supplements and comparisons',()=>{
  const text='A provisional allocation was 120 hours. The signed plan approved 81 hours. After using 16 hours, how many remain?';
  assert.deepEqual(supersededQuantity(text),{obsolete:'120',current:'81',used:'16'});
  for(const q of [text.replace('approved','approved an additional'),text.replace('approved','did not approve'),
    text.replace('approved','also approved'),text.replace('81 hours','81 days'),text.replace('using','adding'),
    text.replace('16 hours','16 hours per team'),text.replace('remain','remain if both are combined'),
    text.replace('provisional','prior'),text.replace('81 hours','-81 hours'),
    'I proposed 20 thousand dollars. They approved 15 thousand euros. After using 4 thousand euros, how many thousand remain?'])
    assert.equal(supersededQuantity(q),undefined,q);
});
test('local validation asks for clarification when both attempts combine a superseded plan',async()=>{
  const prompt='The proposed limit was 60 hours. The team approved 48 hours. After using 6 hours, how many remain? Return only the number.';
  for(const [replies,expected] of [[['48 - 6'],'42'],[['60+48-6','42'],'42'],[['60+48-6','102'],/replace the proposal/]]){
    const ask=localMeetingAnswer(localReasoning('33001','test',async ()=>Response.json({
      choices:[{finish_reason:'stop',message:{content:replies.shift()}}]
    }),'qwen35-9b-q6'));
    const text=await ask({question:prompt,signal:new AbortController().signal});
    if(typeof expected==='string')assert.equal(text,expected);
    else assert.match(text,expected);
    assert.equal(replies.length,0);
  }
});

import {fresh,summarize} from '../tools/scout-lab/frontier/round.cjs';
test('a new round rejects overlap and counts a missing mode against the release goal',()=>{
  const seeds=[4000453856,1445918790,1208963018];
  const result=fresh([{rows:bank.generate(seeds[0])}],()=>seeds.shift());
  assert.equal(result[0].seed,1445918790);
  const rows=result.flatMap(t=>t.rows);
  assert.equal(rows.length,38);
  const attempts=rows.flatMap(({id,i})=>['chat','call-transcript','meeting'].map(mode=>({
    id,i,mode,pass:true,answer:bank.digest('test')
  })));
  assert.equal(summarize(rows,attempts).passed,true);
  attempts.pop();
  const partial=summarize(rows,attempts);
  assert.equal(partial.passed,false);
  assert.equal(partial.results[2].missing,1);
  assert.deepEqual(partial.misses.at(-1).routes,['meeting']);
});
test('shared transcript instructions preserve attribution, figures and scope across local meeting answers',async()=>{
  let system;
  const ask=localMeetingAnswer(localReasoning('33001','test',async(url,init)=>{
    system=JSON.parse(init.body).messages[0].content;
    return Response.json({choices:[{finish_reason:'stop',message:{content:'Nine.'}}]});
  },'qwen35-9b-q6'));
  await ask({question:'What size?',entries:[{name:'Ana',text:'Make it nine.'}],signal:new AbortController().signal});
  assert.match(system,/speaker attribution/);
  assert.match(system,/later corrections/);
  assert.doesNotMatch(system,/Make it nine/);
});

test('replaced time limits count elapsed work only with explicit evidence',()=>{
  const text='An old schedule allowed 100 hours. A new schedule replaces that with 80 hours. After 12 hours of service, how much time remains?';
  assert.deepEqual(supersededQuantity(text),{obsolete:'100',current:'80',used:'12'});
  assert.equal(supersededQuantity(text.replace('replaces','combines')),undefined);
  assert.equal(supersededQuantity(text.replace('service','new credit')),undefined);
});

import {generate as arena} from '../tools/scout-lab/arena/cases.cjs';
test('a repeated profit and cost pair draws a distinct calculation with an independent key',()=>{
  const rows=arena(2228361002);
  assert.equal(new Set(rows.map(r=>r.id)).size,7500);
  const cases=rows.filter(r=>r.name==='gross profit');
  assert.equal(cases.length,200);
  for(const r of cases){
    const [revenue,cost]=r.input.match(/\d+/g).map(Number);
    assert.equal(r.expected,'$'+(revenue-cost).toLocaleString('en-US')+' gross profit, before operating expenses.');
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {visualRequest,projectVisual} from '../server/meetings/live-visual.mjs';
import {recap} from '../server/meetings/participant.mjs';
import data from './meeting-conversation-fixtures.cjs';
for(const [k,q,...texts] of data)test(k+' from conversation',()=>{
  const entries=texts.map((text,i)=>({text,name:i?'Lee':'Maya',at:i}));
  for(const prefix of ['','Can you please ','Hey, could we ','Okay, let’s ','I would like to ','Would you just ']){
    const s=visualRequest(prefix+q+'?');
    assert.equal(s?.style,k,prefix+q);
    const v=projectVisual(s,entries,recap(entries));
    assert.ok(!v.example,JSON.stringify(v));
    if(!['mock','site','image','board'].includes(k))assert.ok(v.rows.length>=2,JSON.stringify(v));
    if(k==='calendar')assert.deepEqual(v.rows,[['Maya','Monday','09:00','11:00'],['Lee','Monday','10:00','14:00']]);
    if(k==='org')assert.deepEqual(v.rows,[['Alex','Maya'],['Dana','Lee']]);
    if(k==='kpi')assert.deepEqual(v.rows,[['Revenue',50000,'$'],['Expenses',30000,'$']]);
  }
});

test('natural corrections, mixed amounts, automatic format and follow-ups',()=>{
  const entries=['Sales were twenty thousand dollars in January','February was thirty thousand dollars','Marketing gets forty percent','Product gets sixty percent'].map((text,at)=>({text,at,name:'Maya'}));
  const view=s=>projectVisual(s,entries,recap(entries));
  assert.deepEqual(view(visualRequest('show sales over time')).panels[0].rows,[['January',20000],['February',30000]]);
  const spec=visualRequest('Could we put that up?',null,entries);
  assert.equal(spec.style,'pie');
  assert.deepEqual(view(spec).rows,[['Marketing',40,'%'],['Product',60,'%']]);
  entries.push({name:'Lee',at:5,text:'Actually, marketing gets thirty percent and product gets seventy percent.'});
  assert.deepEqual(view(spec).rows,[['Marketing',30,'%'],['Product',70,'%']]);
  const bar=visualRequest('Make that a bar chart',spec,entries);
  assert.deepEqual(view(bar).panels[0].rows,[['Marketing',30],['Product',70]]);
  assert.equal(view(visualRequest('Put that in a table',bar)).style,'table');
  const inline=visualRequest('Show me a pie chart with Marketing at forty percent and Design at sixty percent');
  assert.deepEqual(projectVisual(inline,[],{}).rows,[['Marketing',40,'%'],['Design',60,'%']]);
});
test('do not claim private, negated, or ordinary meeting speech as visuals',()=>{
  for(const q of ['Do not show the budget split','Never show this on a chart','show my calendar','open my spreadsheet','I saw a pie chart yesterday','what is a heatmap?','stop the recording','please do not show a graph'])assert.equal(visualRequest(q),undefined,q);
});

function conversation(texts){
  const entries=texts.map((text,i)=>({text,name:['Maya','Lee','Dana'][i%3],at:Date.now()-texts.length+i}));
  return (question,previous)=>{
    const spec=visualRequest(question,previous,entries);
    assert.ok(spec,question);
    return {spec,view:projectVisual(spec,entries,recap(entries))};
  };
}
test('mix of units, incomplete percentage totals and topic isolation',()=>{
  const turn=conversation(['Marketing gets 40%','Product gets 60%','I report to Dana','We are free this Monday',
    'Revenue was one point two million dollars','Our churn rate was five percent','Signups reached 200']);
  const {view,spec}=turn('Give us the key figures');
  assert.deepEqual(view.rows,[['Revenue',1200000,'$'],['Churn rate',5,'%'],['Signups',200,'']]);
  const next=turn('How about a table instead?',spec);
  assert.equal(next.view.style,'values');
  assert.deepEqual(next.view.rows,view.rows);
  const pie=turn('What’s the breakdown of our budget?');
  assert.deepEqual(pie.view.rows,[['Marketing',40,'%'],['Product',60,'%']]);
  const incomplete=turn('Change marketing to thirty percent',pie.spec);
  assert.match(incomplete.view.question,/remaining 10%/);
  assert.deepEqual(incomplete.view.rows,[]);
  const fixed=turn('Change product to seventy percent',incomplete.spec);
  assert.deepEqual(fixed.view.rows,[['Marketing',30,'%'],['Product',70,'%']]);
  const high=turn('Change product to eighty percent',fixed.spec);
  assert.match(high.view.question,/110%/);
});
test('automatic chart choice handles casual requests and multiple speakers',()=>{
  const show=conversation(['We spent $500 on ads','We spent $200 on design']);
  for(const q of ['Can we see a chart of that?','Can you give me a visual of that?','Pick whichever chart you think is best','Put that up for us','Use whatever visualization fits best']){
    assert.deepEqual(show(q).view.rows,[['Ads',500,'$'],['Design',200,'$']],q);
  }
  assert.deepEqual(conversation(['Sam and Pat report to Maya.','Lee manages Alex and Dan.'])('Can we see a visual of that?').view.rows,
    [['Maya','Sam'],['Maya','Pat'],['Lee','Alex'],['Lee','Dan']]);
});
test('calendar combines hours only on matching days and removes withdrawn hours',()=>{
  const free=['I’m free from 9 to 11 on Friday','Friday from 10 to noon works for me'];
  const view=conversation(free)('Show who’s free').view;
  assert.deepEqual(view.shared,[['Friday','10:00','11:00']]);
  assert.deepEqual(conversation([...free,'I am free on Saturday from 10 to noon'])('Show who’s free').view.shared,[]);
  assert.equal(conversation([...free,'I am free on Friday from 10 to noon','I am no longer available Friday'])('Show availability').view.rows.some(r=>r[0]==='Maya'),false);
});
test('time series separates amounts, dates, questions and later corrections',()=>{
  const show=conversation(['Revenue came in at one point two million dollars in January','It climbed to 1.5 million dollars in February.','What if March were $3 million?','We meet March 15.']);
  assert.deepEqual(show('Graph our revenue').view.panels[0].rows,[['January',1200000],['February',1500000]]);
  const corrected=conversation(['January sales were $12k','actually it was $10k','February sales were $15k']);
  assert.deepEqual(corrected('Show me how this has evolved').view.panels[0].rows,[['January',10000],['February',15000]]);
  assert.deepEqual(conversation(['Design runs from December 28 2026 through January 3 2027','Testing from January 4 to the 9th 2027'])('show our project plan').view.rows,
    [['Design','2026-12-28','2027-01-03'],['Testing','2027-01-04','2027-01-09']]);
});

test('direct bar and table requests use conversational amounts with their own units',()=>{
  const turn=conversation(['Marketing gets forty percent','Product gets sixty percent']);
  for(const q of ['Show that as a bar chart','Give us a table','Make a chart showing the budget']){
    assert.deepEqual(turn(q).view.panels[0].rows,[['Marketing',40],['Product',60]],q);
  }
  for(const q of ['Can you chart that for me?', 'Make me a chart from what everyone’s been saying',
    'Can we plot these numbers?', 'Throw that up on the screen', 'Put it up in Scout’s tile']){
    assert.deepEqual(turn(q).view.rows,[['Marketing',40,'%'],['Product',60,'%']],q);
  }
  assert.deepEqual(conversation(['Revenue reached $500','Churn was 3%'])('Show a table').view.rows,
    [['Revenue',500,'$'],['Churn',3,'%']]);
  assert.equal(conversation(['Revenue reached $500','Churn was 3%'])('Show a chart of the budget').view,undefined);
});

test('supplied categories keep their units and only accept relevant later corrections',()=>{
  const spec=visualRequest('Show a line chart of regional orders. North 1,500, South 2,000.');
  const entries=[{text:'North 999, South 998',at:spec.at-1},{text:'Ads 80, Search 20',at:spec.at+1},
    {text:'Actually South was 2,050.',at:spec.at+2}];
  const view=projectVisual(spec,entries,recap(entries));
  assert.equal(view.style,'line');
  assert.deepEqual(view.panels[0].rows,[['North',1500],['South',2050]]);
  const pie=visualRequest('Draw a pie chart of pilot signups. North forty-two percent and South fifty-eight percent.');
  assert.deepEqual(projectVisual(pie,[],{}).rows,[['North',42,'%'],['South',58,'%']]);
  const mixed=visualRequest('Make a table of results. Revenue $1.5k, Growth 12%.');
  assert.deepEqual(projectVisual(mixed,[],recap([])).rows,[['Revenue',1500,'$'],['Growth',12,'%']]);
  const months=visualRequest('Show a line chart of pilot signups. January 42, February 58.');
  const updated=visualRequest('Change February to sixty signups',months);
  assert.deepEqual(projectVisual(updated,[],recap([])).panels[0].rows,[['January',42],['February',60]]);
});

test('continuous conversation keeps unrelated locations and comparisons out of later visuals',()=>{
  const texts=[];
  let previous;
  for(const [style,question,...facts] of data){
    texts.push(...facts);
    const result=conversation(texts)('Could we '+question+'?',previous);
    assert.equal(result.view.style,style);
    assert.ok(!result.view.example,style);
    if(style==='map')assert.deepEqual(result.view.rows.map(row=>row[0]),['London','Tokyo']);
    if(style==='compare')assert.deepEqual(result.view.rows.map(row=>row[0]),['Orbit','Atlas']);
    previous=result.spec;
  }
});

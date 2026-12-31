import test from 'node:test';
import assert from 'node:assert/strict';
import {visualRequest,projectVisual} from '../server/meetings/live-visual.mjs';
import {recap} from '../server/meetings/participant.mjs';
const data=[
  ['pie','see how the budget is split','Marketing gets forty percent','Product gets sixty percent'],
  ['donut','put those proportions into a ring chart','We spent $200 on design','We spent $300 on advertising'],
  ['heat','highlight the busiest days','Design scored three, seven and five','Product scored nine, three and eight'],
  ['scatter','plot the relationship between visits and orders','Boston had 20 visits and 5 orders','London had 25 visits and 9 orders'],
  ['candles','show the price action','Monday opened at 10, high of 15, low of 8 and closed at 12','Tuesday opened at 12, high of 14, low of 9 and closed at 11'],
  ['gantt','lay out our project schedule','Design runs from January 2 to January 9','Testing starts January 10 through January 12'],
  ['map','show where our customers are located','Our customers are in London','The others are in Tokyo'],
  ['math','graph that equation','The equation is x squared plus two','Sounds good'],
  ['mind','group those ideas','Marketing includes ads and search','Product includes testing and research'],
  ['org','draw the team hierarchy','I report to Alex','I report to Maya'],
  ['compare','put the options side by side','Orbit costs $50 and takes three weeks','Atlas costs $40 and takes four weeks'],
  ['calendar','see when everyone is free','I am free Monday from nine to eleven am','Monday works from ten am until two pm'],
  ['mock','sketch a landing page','The headline should say New horizons','The button should say Join us'],
  ['site','pull up that link','The site is https://example.org','Okay'],
  ['image','bring up that screenshot','It is at https://example.org/art.png','Great'],
  ['kpi','see our key figures','Revenue was fifty thousand dollars','Expenses were thirty thousand dollars'],
  ['kanban','show our outstanding work','Design is done','Testing is in progress'],
  ['board','open a blank canvas','Lets draw','Ready']
];
for(const [k,q,...texts] of data)test(k+' from conversation',()=>{
  const entries=texts.map((text,i)=>({text,name:i?'Lee':'Maya',at:i}));
  for(const prefix of ['','Can you please ','Hey, could we ','Okay, let’s ','I would like to ','Would you just ']){
    const s=visualRequest(prefix+q+'?');
    assert.equal(s?.style,k,prefix+q);
    const v=projectVisual(s,entries,recap(entries));
    assert.ok(!v.example,JSON.stringify(v));
    if(!['mock','site','image','board'].includes(k))assert.ok(v.rows.length>=2,JSON.stringify(v));
    if(k==='calendar')assert.deepEqual(v.rows,[['Maya','Monday','09:00','11:00'],['Lee','Monday','10:00','14:00']]);
    if(k==='org')assert.deepEqual(v.rows,[['Alex','Maya'],['Maya','Lee']]);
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

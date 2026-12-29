import test from 'node:test';
import assert from 'node:assert/strict';
import engine from '../src/features/tools/simulations.js';

const {simulationModels:models,simulationStatistics:stats,simulationComparisonPrompt}=engine;
const close=(actual,expected,epsilon=1e-6)=>assert(Math.abs(actual-expected)<epsilon,String(actual));

test('known paired and Welch results, Wilson coverage and Holm correction',()=>{
  const paired=stats.means([0,0,0],[1,2,3],true);
  close(paired.estimate,2);
  close(paired.p,.0741799002);
  close(paired.low,-.484137711,1e-5);
  const welch=stats.means([1,2,3,4,5],[2,4,6,8,10]);
  close(welch.estimate,3);
  close(welch.df,5.882352941);
  assert(welch.low<0&&welch.high>0);
  const zero=stats.wilson(0,10);
  close(zero.high,.2775328);
  assert.equal(zero.low,0);
  assert.deepEqual(stats.holm([.03,.001,.02,.7]),[.06,.004,.06,.7]);
  assert(stats.planning({effect:.5,deviation:1,power:.9})>stats.planning({effect:.5,deviation:1,power:.8}));
});

test('Fisher exact and paired exact McNemar match known probabilities',()=>{
  const values=(one,n)=>[...Array(one).fill(1),...Array(n-one).fill(0)];
  const fisher=stats.proportions(values(1,10),values(11,14));
  close(fisher.p,.00275945618);
  const left=[1,...Array(7).fill(0),...Array(17).fill(0)];
  const right=[0,...Array(7).fill(1),...Array(17).fill(0)];
  const paired=stats.proportions(left,right,true);
  close(paired.p,.0703125);
  assert.equal(paired.better,1);
  assert.equal(paired.worse,7);
  assert(paired.low<paired.estimate&&paired.estimate<paired.high);
});

test('path replay reproduces every retained outcome, timed overrides stay within their range',async()=>{
  const template=models.byId.get('inventory-forecast');
  const data={templateId:template.id,settings:{...template.settings,periods:5},mode:'monte',samples:12,threshold:480,seed:71,variation:14,
    events:[{from:2,to:3,input:'outflow',value:160}]};
  const result=await models.analyze(data);
  assert.equal(result.pathOutcomes.length,data.samples);
  assert.equal(result.pathOutcomes.filter(row=>row[1]>=0).length,result.breached);
  for(const [i,row] of result.pathOutcomes.entries()){
    const replay=models.replayPath(data,i);
    assert.equal(row[0],replay.at(-1));
    assert.equal(row[1],replay.findIndex(value=>value<data.threshold));
    assert.equal(row[3],replay.filter(value=>value<data.threshold).length);
  }
  const fixed={...data,mode:'fixed'};
  const raw=models.series({...fixed,events:[]}),timed=models.series(fixed);
  assert.equal(raw[1],timed[1]);
  assert(timed[2]<raw[2]);
  assert.equal(timed[5]-timed[4],raw[5]-raw[4]);
  assert.throws(()=>models.normalize({...data,events:[{from:1,to:8,input:'outflow',value:12}]}),/Timed override/);
});

test('event queue carries unfinished service forward; regime transitions affect the next period',()=>{
  const queue={templateId:'discrete-event-service-queue',settings:{arrivals:2,servers:1,duration:90,window:60,periods:2},
    mode:'fixed',threshold:30,variation:0,samples:10,seed:12};
  assert.deepEqual(models.series(queue),[0,30,150]);
  const regime={...queue,templateId:'cash-under-changing-demand-regimes',settings:{
    initial:100,receipts:100,cost:80,initialStress:0,enterStress:100,exitStress:100,stressLoss:50,stressCost:0,periods:3}};
  assert.deepEqual(models.series(regime),[100,120,90,110]);
});

test('custom formula handles operator precedence and division errors without evaluation of code',()=>{
  const data={templateId:'custom-formula-model',formula:'previous + (a - b * shock) / 2',settings:{initial:20,a:8,b:2,periods:3},
    mode:'fixed',variation:0,samples:10,seed:42,threshold:0};
  assert.deepEqual(models.series(data),[20,23,26,29]);
  assert.throws(()=>models.series({...data,formula:'previous + process.exit(0)'}),/Use numbers/);
  assert.throws(()=>models.series({...data,formula:'1 / (a - a)'}),/divided by zero/);
  assert.equal(stats.means([1,1],[2,2],true).p,null);
});

test('correlated inputs use repeatable draws and timed overrides change only their own input',async()=>{
  const input={templateId:'custom-formula-model',formula:'previous + a - b',settings:{initial:50,a:10,b:10,periods:2},
    mode:'monte',variation:0,samples:12,seed:42,threshold:0,
    uncertainty:[{input:'a',distribution:'normal',spread:2},{input:'b',distribution:'normal',spread:2}]};
  const matched=await models.analyze({...input,correlation:1});
  assert(matched.pathOutcomes.every(row=>Math.abs(row[0]-50)<1e-10));
  const inverse={...input,correlation:-1,events:[{from:1,to:1,input:'a',value:10}]};
  const result=await models.analyze(inverse);
  assert(result.pathOutcomes.some(row=>Math.abs(row[0]-50)>1));
  for(const [index,row] of result.pathOutcomes.entries())assert.equal(row[0],models.replayPath(inverse,index).at(-1));
});

test('comparison confidence changes interval width and sample planning without changing the p-value',()=>{
  const base=[10,14,18,22,26,30],other=[11,16,22,23,30,36];
  const narrow=stats.means(base,other,true,.9);
  const wide=stats.means(base,other,true,.99);
  assert.equal(narrow.p,wide.p);
  assert(wide.high-wide.low>narrow.high-narrow.low);
  const planning={effect:.5,deviation:1,power:.8};
  assert(stats.planning({...planning,confidence:.99})>stats.planning({...planning,confidence:.9}));
});


test('adverse tail selects model direction and weights fractional boundary paths',()=>{
  const values=[0,10,20,30,40];
  assert.deepEqual(stats.adverseTail(values,false,[30]),[{percentage:30,cutoff:10,average:5/1.5,paths:2}]);
  assert.deepEqual(stats.adverseTail(values,true,[30]),[{percentage:30,cutoff:30,average:55/1.5,paths:2}]);
  assert.deepEqual(stats.adverseTail(values,true,[1]),[{percentage:1,cutoff:40,average:40,paths:1}]);
  assert.deepEqual(stats.adverseTail([20],false),[]);
});


test('Scout risk evidence fits the composer limit with five cases and full sweeps',()=>{
  const names=Array.from({length:5},(_,i)=>'Case '+i+' '.repeat(78)+'overflow');
  const tails=names.map((name,index)=>({name,horizon:240,threshold:13,above:false,unit:'units'.repeat(16),paths:2000,
    risk:index*20,adverse:[{percentage:1,average:-25},{percentage:5,cutoff:-5,average:-15}],
    adverseOutliers:8,worstEnding:-35}));
  const sensitivity={input:'Input'.repeat(16),compareRisk:true,series:names.map(name=>({name,samples:200,savedInput:80.5,
    points:[-10,-5,0,5,10].map(shift=>({shift,value:80.5+shift,risk:53.75223,tail:-1.234567e200}))}))};
  const prompt=simulationComparisonPrompt({tails,sensitivity});
  assert(prompt.length<=4000);
  const {cases,sweep}=JSON.parse(prompt.split('\n\n')[1]);
  assert.equal(cases.length,5);
  assert.equal(cases[4][11],8);
  assert.equal(sweep.rows[4][3].length,5);
});

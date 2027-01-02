import assert from 'node:assert/strict';
import {test} from 'node:test';
import utilities from '../src/features/scout/scout-utilities.js';
import {meetingCalculation} from '../server/meetings/meeting-ask.mjs';

const exchange=(question,reply)=>[{role:'user',content:question},{role:'assistant',content:reply}];
function conversation(){
  const history=[];
  return (prompt,expected)=>{
    const result=utilities.answerTurn(prompt,history);
    assert.equal(meetingCalculation(prompt,history),result,prompt);
    if(expected instanceof RegExp)assert.match(result,expected,prompt);
    else assert.equal(result,expected,prompt);
    if(result!==undefined)history.push(...exchange(prompt,result));
    return result;
  };
}
const range=(from,to,step)=>'What does Python print? Reply with only the output.\nprint(sum(range('+[from,to,step].join(', ')+')))';
function iterativeSum(from,to,step){
  let sum=0n;
  for(let i=from;step>0?i<to:i>to;i+=step)sum+=BigInt(i);
  return String(sum);
}
const dollars=cents=>String(cents/100);
const price=(n,cents)=>'What is the annual cost of '+n+' seats at $'+dollars(cents)+' per seat per month? Number only.';
const business=(qty,sale,cost,fixed)=>'We sell '+qty+' units at $'+dollars(sale)+' each. Fixed costs are $'+dollars(fixed)+'. Unit cost is $'+dollars(cost)+'. What is profit? Number only.';

test('randomized calculation threads stay exact across changed assumptions in chat and meeting handlers',()=>{
  let seed=337740485;
  function draw(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;}
  for(let i=0;i<100;i++){
    const start=draw(280)-140,stop=draw(280)-140,step=(1+draw(8))*(i%2?1:-1);
    const python=conversation();
    python(range(start,stop,step),iterativeSum(start,stop,step));
    python('Reverse the bounds and negate the step. Return only the new sum.',iterativeSum(stop,start,-step));
    python('Use step 0 instead.',undefined);
    const seats=1+draw(120),rate=1+draw(10000),other=seats+2;
    const quote=conversation();
    quote(price(seats,rate),dollars(seats*rate*12));
    quote('What if we use '+other+' seats instead? Number only.',dollars(other*rate*12));
    quote('How did you get that?',/× 12 months/);
    quote('Explain that again with an example.',undefined);
    const pct=conversation();
    const n=100*(1+draw(90)),a=draw(100),b=draw(100);
    pct('Increase '+n+' by '+a+'%. Answer only.',String(n*(100+a)/100));
    pct('Instead decrease the original amount by '+b+'%. Number only.',String(n*(100-b)/100));
    const h=2+draw(42),m=draw(60),time=conversation();
    time('Convert '+h+' hours and '+m+' minutes to minutes. Return only the number.',String(h*60+m));
    time('How many seconds is that? Number only.',String(h*3600+m*60));
    time('Explain both conversions briefly.',/minutes\..+seconds\./);
    const x=1+draw(23),factor=2+draw(10),term=1+draw(36),eq=conversation();
    eq('Solve for x: '+factor+'x + '+term+' = '+(factor*x+term)+'. Return only the number.',String(x));
    eq('Verify by substitution.',new RegExp('Substitution.+\\('+x+'\\)\\+'+term+'='+(factor*x+term)));
    const qty=draw(150)+2,cost=draw(400)+20,margin=1+draw(350),fixed=50+draw(5000),store=conversation();
    store(business(qty,cost+margin,cost,fixed),((qty*margin-fixed)/100).toFixed(2).replace(/\.00$/,''));
    store('How many whole units would break even? Number only.',String(Math.ceil(fixed/margin)));
    store('Explain that break-even point in one sentence.',/fixed costs/);
    store('What if fixed costs are $'+dollars(fixed+100)+' instead? Number only.',String(Math.ceil((fixed+100)/margin)));
  }
});
test('disallowed or ambiguous context, conflicting formats and extra actions defer to reasoning',()=>{
  const question=price(12,1250);
  const follow='What if we use 19 seats instead? Number only.';
  const history=exchange(question,'1800');
  for(const h of [[],history.slice(1),exchange(question,'1801'),exchange(question,'$1800'),
    [...history,...exchange('What is the currency?','USD')],history.toReversed()]){
    assert.equal(utilities.answerTurn(follow,h),undefined);
  }
  for(const prompt of ['What about 10 seats at half price?', 'Make it 3 accounts.', 'Explain why and email the result.',
    'What about 6 seats? JSON only.', 'What if we use 15 seats and add tax?', 'What about 5 seats?\nSend that quote.']){
    assert.equal(utilities.answerTurn(prompt,history),undefined,prompt);
  }
  const ask=conversation();
  ask(business(5,200,210,100),'-1.50');
  ask('How many units would break even? Number only.',undefined);
  ask(range(1,7,3)+'\nprint("extra")',undefined);
  ask('What if we use 5 seats instead? Number only.',undefined);
  const pct=conversation();
  pct('Decrease 80 by 0%. Answer only.','80');
  pct('15%',undefined);
  pct('What about 15% instead? Number only.','68');
  const amounts=conversation();
  amounts(business(5,350,120,1100),'0.50');
  amounts('What about 6 units instead? Answer only.','$2.80');
  amounts('What if unit cost is $1.50? Number only.','1');
  amounts('What if selling price per unit is $1.50? Number only.','-11');
});
test('literal integer edits preserve all other JSON fields and reject ambiguous data',()=>{
  const edit='Keep the same JSON but increment count by two. Return JSON only.';
  const next=(content,prompt=edit)=>utilities.answerTurn(prompt,exchange('Return the result as JSON.',content));
  assert.equal(next('{"name":"count","count" : -4, "active": false}'),'{"name":"count","count" : -2, "active": false}');
  assert.equal(next('{"count":3}','Decrement "count" by 5. JSON only.'),'{"count":-2}');
  for(const reply of ['{"count":1,"count":5}', '{"count":"3"}','{"count":4.3}','{"count":2e3}',
    '{"count":1,"other":{"count":3}}','{"count":9007199254740991}','{"count":null}','{"city":"York"}','bad json']){
    assert.equal(next(reply),undefined,reply);
  }
  for(const prompt of ['Increment count by 2 and send it. JSON only.','Increment "count by 2. JSON only.',
    'Do not increment count by 2. JSON only.','Increment count by one hundred. JSON only.']){
    assert.equal(next('{"count":0}',prompt),undefined,prompt);
  }
});
test('a second request for detail never repeats a previous explanation',()=>{
  const ask=conversation();
  ask('What is the average of 4, 6, 8, 10, 32? Answer only.','12');
  ask('And the median of those same numbers? Answer only.','8');
  ask('Why are they different? One sentence.',/middle.+higher/);
  ask('Why?',undefined);
  ask('Explain in much more detail.',undefined);
});

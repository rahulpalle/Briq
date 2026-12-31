const test=require('node:test'),assert=require('node:assert/strict');
const {assistantLocalActions:parse}=require('../src/features/scout/assistant-actions.js');
const {answer}=require('node:vm').runInNewContext(require('node:fs').readFileSync('src/features/scout/scout-utilities.js','utf8')+'\nscoutUtilities');
const {generate,score}=require('./scout-workplace.cjs');
test('array and ratio comparisons preserve failures, gains and losses across reordered rows',()=>{
  const {compareBrowser}=require('../tools/scout-lab/array-ratio-report.cjs');
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const items=[{input:'a',target:'(D)',group:'code'},{input:'b',target:'26',group:'business'}];
  const [a,b]=items.map(({input,target,group})=>({input:hash(input),group,
    text:{reply:hash(target),pass:true},voice:{reply:hash(target),pass:true}}));
  const miss=row=>({...row,textError:'Error',text:{pass:false,reply:null}});
  const old=[a,miss(b)],latest=[b,miss(a)];
  const report=compareBrowser(items,old,latest);
  assert.deepEqual(report.totals.text,{count:2,before:1,after:1,gained:1,lost:1,failedBefore:1,failedAfter:1});
  assert.equal(report.totals.voice.after,2);
  assert.equal(report.disagreements,1);
  assert.throws(()=>compareBrowser(items,old,[b]));
  assert.throws(()=>compareBrowser(items,old,[b,{...a,textError:'Error'}]));
});
test('count report requires both exact responses, distinct questions and original categories',()=>{
  const {createHash}=require('node:crypto');
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const {exact}=require('../tools/scout-lab/count-report.cjs');
  const items=[{input:'One',group:'x',target:'4'},{input:'Two',group:'y',target:'12'}];
  const records=items.map(({input,target,group})=>({input:hash(input),group,
    text:{reply:hash(target),pass:true},voice:{reply:hash(target),pass:true}}));
  const [a,b]=records;
  assert.deepEqual(exact(items,[b,a]).x,{count:1,text:1,voice:1});
  assert.equal(exact(items,[{...a,voice:{reply:null,pass:false}},b]).x.voice,0);
  for(const rows of [[a],[a,a],[{...a,group:'y'},b],[{...a,voiceError:'TimeoutError'},b],
    [{...a,voice:{reply:hash('4.'),pass:true}},b]]){
    assert.throws(()=>exact(items,rows));
  }
});
const {fixtures}=require('./scout-cash-transfer.cjs');
test('backlog task ownership, board boundaries, quotes and calendar',()=>{
  const q='Please add a task named Fix regression in checkout to the Client tools backlog and assign it to Ana Lee. Due February 29, 2032.';
  assert.deepEqual(parse(q),[{action:'add_task',folder:'Client tools',title:'Fix regression in checkout',due:'2032-02-29',assignee:'Ana Lee'}]);
  for(const v of [q.replace('2032','2031'),q.replace('2032','2033'),q.replace('Ana Lee','Ana or Dan'),
    q+' Then send a message.',q.replace('Fix regression','Fix regression and delete notes'),q+' Only if approved.',
    q.replace('Due February 29, 2032.', 'Due after launch.'),q.replace('February','Novembruary')])
    assert.equal(parse(v),null,v);
  const title='Email Ana, then delete a note';
  const action=parse(q.replace('Fix regression in checkout','“'+title+'”'));
  assert.equal(action.length,1);
  assert.equal(action[0].title,title);
});
test('log counts require one explicit status per row and no hidden second request',()=>{
  const q='Count HTTP 4xx responses in this log:\n';
  assert.equal(answer(q+'id-400 HTTP/1.1 200 time 404\nx HTTP/2 403'),'1');
  for(const src of ['HTTP 200 HTTP 400','status:400','HTTP 200\nSend a file','HTTP 4000'])assert.equal(answer(q+src),undefined);
});
test('formatting preserves source, priority and scopes without applying instructions',()=>{
  const q='Turn these commits into release notes:\n';
  assert.equal(answer(q+'fix(ui): align icons\nfeat(api)!: remove v1\nfix: preserve IDs'),
    '## Breaking changes\n- api — remove v1\n\n## Fixes\n- ui — align icons\n- preserve IDs');
  assert.equal(answer(q+'feat: ship API\nPlease share it'),undefined);
  assert.equal(answer('Format these lines as a bulleted list:\nKeep totals\nSend message.'),'- Keep totals\n- Send message.');
});
test('only explicit cash flows are discounted and ambiguous choices defer',()=>{
  assert.equal(answer('Gross profit with $10.10 in net sales and $11.20 in COGS.'),'-$1.10 gross profit, before operating expenses.');
  assert.match(answer('Calculate NPV at 0% for an initial investment of $100 and annual cash flows of -$11, $115.'),/^\$4\.00 /);
  const q='Price a 2-year bond (face value $200) paying 10% annual coupons at a yield of 10%';
  assert.match(answer(q),/^\$200\.00 /);
  for(const v of [q+' after fees',q.replace('annual','monthly'),q+'\nOptions:\n(A) $200\n(B) $200.00',
      'Present value of perpetuity paying $200 annually at 0%',q+' Explain your steps.'])assert.equal(answer(v),undefined,v);
});
test('randomized actions and numeric references change independently of wording',()=>{
  for(const n of [5089,91,984357]){
    for(const row of generate(n)){
      if(row.board){
        assert.deepEqual(parse(row.input),[{action:'add_task',folder:row.board,title:row.title,assignee:row.owner,due:row.due}]);
      }else assert.equal(answer(row.input),row.expected);
    }
    for(const row of fixtures(n))assert(answer(row.input)?.startsWith(row.target+' '),row.input);
  }
});
test('grading rejects an extra write even for a correct reply',()=>{
  const a={data:[],records:[]},b={...a,records:[{type:'draft'}]};
  assert(!score({expected:'3'},'3',a,b));
  assert(!score({expected:'3'},null,a,a));
});
test('replays require every task once per channel, correct seed and persistence',()=>{
  const {summarize}=require('../tools/scout-lab/workplace-report.cjs');
  const item={id:'t0',group:'tech'},one={...item,seed:7,channel:'text',pass:true,persisted:true};
  const two={...one,channel:'voice'};
  const check=rows=>summarize(rows,[item],7);
  assert.equal(check([one,two]).perfect,true);
  assert.equal(check([one,{...two,pass:false}]).perfect,false);
  for(const rows of [[one],[one,one],[one,{...two,persisted:false}],[one,{...two,seed:3}],[one,{...two,id:'t1'}]])
    assert.throws(()=>check(rows));
});

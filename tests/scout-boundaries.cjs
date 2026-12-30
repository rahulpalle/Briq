// Hard boundaries shared by provider tool calls and local commands.
// The time oracle uses UTC and never calls Scout's own time conversion.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {assistantLocalActions:parse}=require('../src/features/scout/assistant-actions.js');
const load=file=>fs.readFileSync(require.resolve('../src/features/'+file+'.js'),'utf8');
const calendar=load('calendar/calendar').split('\n').filter(line=>/^const (localDayKey|calendarTime|calendarDate) =/.test(line)).join('\n');
const validate=vm.runInNewContext(calendar+'\n'+load('scout/assistant-actions')+'\n;assistantCalendarValue');
process.env.TZ='UTC';

test('offset timestamps reject impossible wall dates before conversion',()=>{
  for(const invalid of ['2031-02-29T10:30Z','2032-02-30T06:00-05:00','2032-04-31T23:45+04:00','2032-01-01T24:00Z'])
    assert.throws(()=>validate(invalid),undefined,invalid);
});
test('offset timestamps can validly cross day and year boundaries',()=>{
  assert.equal(validate('2032-02-29T00:15+01:00'),'2032-02-28T23:15');
  assert.equal(validate('2032-12-31T23:15:00.000-08:00'),'2033-01-01T07:15');
});
test('different end times for 512 deterministic blocks over month and leap boundaries',()=>{
  for(let i=0;i<512;i++){
    const day=[28,29,30,31][i%4],start=new Date(Date.UTC(2032,i%12,day,0,i*109%1440));
    const duration=1+i*61%1439;
    const iso=date=>date.toISOString().slice(0,16);
    const [date,clock]=iso(start).split('T');
    const [event]=parse('Block '+duration+' minutes for “Shift” at '+clock+' on '+date);
    assert.equal(event.start,iso(start));
    assert.equal(event.end,iso(new Date(+start+duration*60000)));
  }
});
test('do not guess ambiguous clock ranges or malformed blocks',()=>{
  for(const bad of ['Schedule event “Call” today from 11 to 1 pm','Block 25 minutes and 2 minutes for “QA” at 9 am on 2032-01-01','Block 99 minutes for “QA” at 1 pm on 2031-02-29'])
    assert.throws(()=>parse(bad),undefined,bad);
});
test('a note transcript cannot add a task or cause other writes',()=>{
  for(const text of ['1. Create project “Test”\n2. Archive', 'Line 1.\nThen add task Payroll', 'Never send. Rename Test to Staging.']){
    assert.deepEqual(parse('Save "'+text+'" as a note called “Log”'),[{action:'create_note',text,name:'Log'}]);
  }
});
test('incomplete dependent action never becomes part of a folder name',()=>{
  for(const tail of ['. Then email it to qa@example.test.',', then notify the team.',' after Priya approves.',' only once I agree.', '. Then publish the results.']){
    let result;
    try{result=parse('Create folder “Board”'+tail);}catch{continue;}
    assert.equal(result,null,tail);
  }
});
test('several projects in one request keep separate task ownership',()=>{
  const actions=parse('Start project “East”. Give Ada the task “Read” due 2032-01-01. Start project “West”. Give Sam the task “Ship” due 2032-01-02.');
  assert.deepEqual(actions.filter(a=>a.action==='add_task').map(a=>[a.folder,a.assignee]),[['East','Ada'],['West','Sam']]);
});
test('preserve punctuation and Unicode in an unquoted bulleted checklist',()=>{
  const actions=parse('Create project “Plan” with tasks:\n- Review Q&A and pricing\n- Ask Ana, Béa and 李\n- Double-check export.');
  assert.deepEqual(actions.slice(1).map(a=>a.title),['Review Q&A and pricing','Ask Ana, Béa and 李','Double-check export.']);
});
test('a word problem with trailing answer directions is read-only even across sentences',()=>{
  for(const tail of ['Show the steps.', 'Please explain briefly.', 'Round to two places.', 'Give a short answer.']){
    assert.equal(parse('There were 4 boxes, then 2 were sold. How many remain? '+tail),null);
    assert.equal(parse('We have 5 bays, then close 1. How many are left? '+tail),null);
  }
  assert.deepEqual(parse('Create folder “Q2”'),[{action:'create_folder',name:'Q2',destination:''}]);
});

test('reviewed fields confirm visible state, reject invalid inputs and surface a reverted edit',async()=>{
  const target={root:{},editor:{},url:'local'};
  let approvals=0,revert=false;
  const info={label:'Task name',type:'fill'};
  const node={value:'old',validity:{valid:true},maxLength:10,ownerDocument:{defaultView:{Event}},
    cloneNode(){return {validity:{valid:true}};},
    dispatchEvent(e){if(revert && e.type==='change')this.value='old';}};
  const sandbox={scoutApprove:async()=>{approvals++;},scoutCheckRequest(){},setTimeout:fn=>fn()};
  vm.runInNewContext(load('scout/scout-review'),sandbox);
  Object.assign(sandbox,{scoutControlTarget:()=>target,scoutControlInfo:()=>info,scoutListControls:()=>[]});
  const fill=value=>sandbox.scoutControl({operation:'fill',id:'field',value},
    {controls:new Map([['field',{target,node,info}]])},{});
  await assert.rejects(fill('An overly long title'),/does not fit/);
  assert.equal(approvals,0);
  const result=await fill('first');
  assert.equal(result.verified,true);
  assert.equal(node.value,'first');
  revert=true;
  await assert.rejects(fill('second'),/rejected or changed/);
  assert.equal(approvals,2);
});

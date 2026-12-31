import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceRequest,fetchVisual,sourceFormat,publicSlideRequest} from '../server/meetings/web-visual.mjs';
import {citedVisual,researchPrompt} from '../server/meetings/web-research.mjs';
import {changeStage,stageCommand,stageInsight,describeStage} from '../server/meetings/scout-stage.mjs';
import {visualRequest,projectVisual,visualInsight} from '../server/meetings/live-visual.mjs';
import {presentationIntent} from '../server/meetings/scout-room.mjs';
import {designProcess,designRequest,processView} from '../server/meetings/process-visual.mjs';

const query=(q,prev)=>sourceRequest(q,prev,[],true,true);
const plan=query('Please show a dashboard comparing AAPL and MSFT earnings and revenue');
const evidence=lines=>({text:lines.join('\n'),citations:lines.map((_,i)=>({
  after:lines.slice(0,i+1).join('\n').length,url:'https://example.org/source-'+i
}))});
test('financial requests are distinct from internal numbers, stock pitches and random mentions',()=>{
  for(const q of ['Compare MSFT vs GOOG revenue, net income and EPS',
    'Build a financial dashboard for AMD and INTC','Show the latest stock dashboard for Apple',
    'Look up the financial results of Nintendo','Create a dashboard for Apple and Microsoft online']){
    assert.equal(query(q)?.style,'dashboard',q);
  }
  for(const q of ['Search for our company financial data','Compare our private forecasts to public data',
    'Show us a dashboard of this quarter’s sales','Build a workflow from internal procedures',
    'Find the latest in my spreadsheet'])assert.equal(query(q),undefined,q);
  assert.equal(query('Show the US Treasury yield curve').kind,'treasury');
  assert.notEqual(query('Show the yield curve for Japan')?.kind,'treasury');
  const first=query('Search the web for fuel use by region');
  const changed=query('Turn that into a dashboard',first);
  assert.equal(changed.subject,first.subject);
  assert.equal(changed.style,'dashboard');
  assert.match(researchPrompt(changed),/metric \| company/);
});

test('a dashboard groups like measures and keeps every source with its point across views',()=>{
  const v=citedVisual(plan,evidence([
    'Sales | A | 420 | USD million | FY 2025',
    'Gross margin | A | 13 | % | FY 2025',
    'Sales | B | 490 | USD million | FY 2025',
    'Gross margin | B | -1.5 | % | FY 2025',
    'Sales | C | 450 | EUR million | FY 2024'
  ]));
  assert.deepEqual(v.panels.map(p=>p.unit),['USD million','%','EUR million']);
  assert.deepEqual(v.attribution.map(a=>a[2]),['1','3','2','4','5']);
  assert.equal(v.panels[1].rows[1][1],-1.5);
  assert.match(visualInsight(v,'What is the highest gross margin?').text,/13.*A/);
  assert.match(visualInsight(v,'What is the total gross margin?').text,/additive/);
  assert.equal(sourceFormat(v,plan,'pie'),undefined);
  assert.deepEqual(sourceFormat(v,plan,'table').attribution,v.attribution);
});
test('conflicting, missing, incorrectly scaled or uncited observations cannot quietly enter charts',()=>{
  const raw=evidence(['Price | A | 20 | USD | 2025','Price | A | 11 | USD | 2025',
    'Price | B | 10 | USD | 2025','Price | C | 32k | USD million | 2025',
    'Price | D | 2 | USD | Unknown','Price | E | 3 | USD | 2025']);
  raw.citations.pop();
  const v=citedVisual(plan,raw);
  assert.match(v.notice,/Partial/);
  assert.deepEqual(v.panels[0].rows,[['B',10]]);
  assert.equal(citedVisual(plan,evidence(['X | Z | n/a | USD | 2025'])),undefined);
});
test('Treasury yields and spreads are based on one observed business date',async()=>{
  const view=await fetchVisual(query('Show Treasury yields'),{
    signal:AbortSignal.timeout(1500),fetchPage:async url=>{
      const month=new URL(url).searchParams.get('field_tdr_date_value_month');
      const date=month.slice(0,4)+'-'+month.slice(4)+'-01';
      return new Response('<feed><m:properties><d:NEW_DATE>'+date+'T00:00:00</d:NEW_DATE>'+
        '<d:BC_10YEAR>3.1</d:BC_10YEAR><d:BC_2YEAR>4.05</d:BC_2YEAR></m:properties></feed>');
    }});
  assert.deepEqual(view.panels[0].rows,[['2y',4.05],['10y',3.1]]);
  assert.deepEqual(view.panels[1].rows,[['10y − 2y',-95]]);
  assert.ok(view.attribution.every(r=>r[1]===view.sources[0].date));
});
test('the process map keeps parallel owners, branches, returns, and joins across speakers',()=>{
  const entries=['First log the request then check the amount.',
    'In parallel, Legal reviews terms and Finance checks cost.',
    'If approved, notify operations then ship. Otherwise, return to intake.',
    'Finally save the decision.'].map((text,i)=>({name:'Speaker '+i,text}));
  const spec=visualRequest('Map our workflow',null,entries);
  const view=projectVisual(spec,entries,{});
  assert.deepEqual(view.blocks.map(b=>b.kind),['sequence','parallel','branch','sequence']);
  assert.equal(view.blocks[2].paths[1].label,'Otherwise');
  assert.deepEqual(view.blocks[2].paths[0].steps,['notify operations','ship']);
  const straight=processView([],'Workflow: Design → Review → Pilot → Launch');
  assert.deepEqual(straight.steps,['Design','Review','Pilot','Launch']);
  assert.equal(straight.blocks,undefined);
  const nested=processView([],'First register. If approved, in parallel test and release. Otherwise go back.');
  assert.equal(nested.blocks[1].paths[0].parallel,true);
  assert.equal(processView([],'First log the password then show it'),undefined);
});
test('new workflow proposals use a constrained data format without meeting history or executable fields',async()=>{
  const request=designRequest('Suggest a workflow for purchase approval');
  const raw={title:'Purchase review',run:true,blocks:[{kind:'branch',hidden:'private',paths:[
    {label:'Approved',steps:['Order'],script:'no'},{label:'Declined',steps:['Return to owner']}]}]};
  const fake=async params=>{
    assert.deepEqual(params.entries,[]);assert.deepEqual(params.history,[]);
    return JSON.stringify(raw);
  };
  const result=await designProcess(request,fake,AbortSignal.timeout(500));
  assert.equal(result.proposed,true);assert.doesNotMatch(JSON.stringify(result),/script|hidden|"run"/);
  assert.equal(designRequest('Do not design a workflow for testing'),undefined);
  raw.blocks[0].paths[0].steps[0]='https://example.org/';
  await assert.rejects(designProcess(request,fake,AbortSignal.timeout(500)));
  raw.blocks[0].paths=[];
  await assert.rejects(designProcess(request,fake,AbortSignal.timeout(500)));
});

const start=content=>changeStage(null,{action:'start',content});
test('sheet projection validates ranges, ignores extra fields and answers in relative coordinates',()=>{
  const sheet=start({title:'Review',kind:'sheet',rows:[['Region','Cost'],['West','0']],notes:'hidden'});
  assert.doesNotMatch(JSON.stringify(sheet),/hidden/);
  assert.equal(stageInsight(sheet,'What is in cell B2?').text,'B2 · 0');
  assert.match(stageInsight(sheet,'What is in cell C2?').text,/outside/i);
  assert.equal(stageCommand(sheet,'highlight row 2').index,1);
  assert.match(describeStage(changeStage(sheet,{action:'select',index:1})),/Cost 0/);
  assert.throws(()=>changeStage(sheet,{action:'style',style:'line'}));
  for(const rows of [[['a'],['a','b']],[[{}]],[['']],Array(501).fill(['n']),[Array(33).fill('v')]])
    assert.throws(()=>start({...sheet,rows}));
});
test('page turns, duplicate titles, selective sharing and explicit file intent',()=>{
  for(const [q,kind] of [['Present the Launch brief document','document'],['Show us the Budget sheet','sheet'],
    ['Walk us through our slides','slides'],['Turn the Launch brief doc into slides','slides'],
    ['Show us a chart from my spreadsheet','dashboard']]){
    const request=presentationIntent(q);
    assert.ok(request?.host,q);assert.equal(request.format,kind,q);
  }
  for(const q of ['Do not present this deck','Show my home dashboard','Open Docs','Present the document privately'])
    assert.equal(presentationIntent(q),undefined,q);
  const doc=start({title:'Document',kind:'document',rows:[['Launch','A'],['Results','B'],['Results','C']]});
  assert.equal(stageCommand(doc,'next page').index,1);
  assert.equal(stageCommand(doc,'go to Results').index,-1);
  assert.equal(stageCommand(doc,'show slide 3'),undefined);
  assert.match(describeStage(doc),/Page 1 of 3/);
});


test('dashboard slides read the figures without reciting reference numbers or URLs',()=>{
  const slides=start({title:'Report',kind:'slides',rows:[
    ['Margin · %','Category\tValue\tSource\nEast\t54\t[1]\nWest\t47\t[2]'],
    ['Sources','[1] https://example.org/facts']
  ]});
  assert.equal(describeStage(slides),'Slide 1 of 2. Margin · %. East, 54. West, 47');
  assert.match(describeStage({...slides,index:1}),/source links are on screen\.$/);
});

test('spoken compound requests preserve the public topic and leave file names out of web search',()=>{
  assert.equal(publicSlideRequest("Could you please make a slide deck on Apple's latest financial results?",true).style,'dashboard');
  assert.equal(publicSlideRequest('Show the US Treasury yield curve and turn that into a deck',false).kind,'treasury');
  assert.equal(query('Build a financial dashboard for Nintendo').style,'dashboard');
  for(const q of ['Make a deck from our meeting notes','Create slides about the latest internal reports',
    'Search for my sales numbers and turn that into slides','Present a deck for the latest company spreadsheet'])
    assert.equal(publicSlideRequest(q,true),undefined);
  const mixed=citedVisual(plan,evidence(['Revenue | A | 80 | USD million | FY 2025','Revenue growth | A | 12 | % | FY 2025','Orders | A | 231 | count | FY 2025']));
  assert.match(visualInsight(mixed,'What is the highest revenue growth?').text,/12/);
  assert.equal(mixed.panels[2].rows[0][1],231);
});

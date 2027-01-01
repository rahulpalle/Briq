import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {participantService} from '../server/meetings/participant.mjs';
import {sourceRequest,fetchVisual,sourceFormat} from '../server/meetings/web-visual.mjs';
import {citedVisual,researchPrompt} from '../server/meetings/web-research.mjs';
import {sharedMeetingAnswer} from '../server/meetings/scout-room.mjs';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {localScoutOptions} from '../meeting-scout-local.mjs';

const direct=(text,previous)=>sourceRequest(text,previous,[],true,true);
const ambient=text=>sourceRequest(text,null,[],false,true);
const sample=['North | 27 | km | 2024','South | 32 | km | 2024'];
const urls=['https://example.org/north','https://example.org/south'];
const evidence=(lines=sample)=>({text:lines.join('\n'),citations:lines.map((line,i)=>({
  url:urls[i%2],after:lines.slice(0,i+1).join('\n').length}))});
const signal=()=>AbortSignal.timeout(5000);
const config=localScoutOptions({OPENAI_API_KEY:'o',ANTHROPIC_API_KEY:'a',GEMINI_API_KEY:'g',SYNCHRONOUS_MODELS:'gpt-5.4,gpt-5-mini,claude-opus-5-5,gemini-3.8-flash'});

test('loopback and Scout Chat resolve the same allowed providers, including the older preview setting',()=>{
  assert.deepEqual(config.models,['gpt-5.4','gpt-5-mini','claude-opus-5-5','gemini-3.8-flash']);
  assert.equal(localScoutOptions({MEETING_SCOUT_KEY:'x'}).apiKey,'x');
  assert.equal(localScoutOptions({}).apiKey,'');
  assert.equal(localScoutOptions({Claudekey:'test'}).anthropicKey,'test');
});

test('broad public subjects and comparisons do not require naming an integration',()=>{
  for(const q of ['Look up ancient irrigation techniques','Search the web for seabird nesting patterns',
    'Show me a timeline of early lunar missions','Compare electric car adoption in Norway and Sweden',
    'Could you graph the last 5 years of inflation in Spain?','What are the newest papers on fusion?',
    'How did NVDA and AMD perform today?','What is the average height of redwood trees?',
    'Compare the population of Italy and Korea','What is the weather in Paris and Rome?',
    'What is the latest football score?', 'Compare electric vehicles in Finland vs Spain online',
    'Can you graph the annual output of solar plants in Portugal?']){
    const plan=direct(q);
    assert.equal(plan?.kind,'search',q);assert.ok(researchPrompt(plan).length<=1600);
  }
  assert.equal(direct('Compare the population of Japan and Canada').kind,'world');
  assert.equal(direct('How much is bitcoin worth right now?').kind,'spot');
  assert.equal(direct('Show USD to EUR rates').kind,'fx');
  assert.equal(ambient('Can we look up the fastest animals online?').kind,'search');
  assert.equal(ambient('Please search the web for New Zealand exports').kind,'search');
});

test('private, ordinary and quoted speech cannot be silently turned into a web query',()=>{
  for(const q of ['Our launch is next month','What is happening today?','What about Alex?','She said search the web for mangoes',
    'He asked us to look up Lin on the web','We should show a chart of flights','The latest revenue is $100k',
    'Is that online?', 'Search the web for my personal data', 'Do not look this up online'])assert.equal(ambient(q),undefined,q);
  for(const q of ['What is a stack in computer science?', 'What is an org chart?', 'Search CRM for Noah', 'Search Slack for Max', 'What is 7 times 9?',
    'What is the definition of a bond?', 'What did we agree to today?','How many files are in my inbox?',
    'Look this up privately','Search for our private work online','Show an online chart of our budget',
    'Search online for what they said','Search for my phone number 1234567890','Show a timeline of the meeting',
    'Create an email from the latest news','Check the latest at https://example.org/?access_token=abc',
    'Chart sales in Q1 and Q2','Do not look up the weather in Berlin',
    'Research logistics and draft a memo','What is the status of this project?'])assert.equal(direct(q),undefined,q);
});

test('public follow-ups use only the previous search subject and support refreshing',()=>{
  const first=direct('Search online for tidal energy in Scotland');
  const next=direct('What about France?',first);
  assert.match(next.subject,/tidal energy in Scotland.*France/);
  assert.equal(next.continuation,true);
  assert.equal(direct('Refresh that',next),next);
  assert.equal(direct('How about a table?',next),undefined);
  assert.equal(direct('How about my calendar?',next),undefined);
  assert.equal(sourceRequest('What about our secret project?',next,[],false,true),undefined);
});

test('Chat routing, web-only tools and source spans work across all three hosted providers',async()=>{
  const calls=[];
  const ask=sharedMeetingAnswer(createScoutHandler({...config,queryModel:async(url,init)=>{
    const body=JSON.parse(init.body);
    const {text,citations}=evidence();
    calls.push({url,body});
    if(url.includes('anthropic'))return Response.json({content:sample.map((line,i)=>({type:'text',text:(i?'\n':'')+line,
      citations:[{type:'web_search_result_location',url:urls[i]}]}))});
    if(url.includes('googleapis'))return Response.json({candidates:[{content:{parts:[{text}]},groundingMetadata:{
      groundingChunks:urls.map(uri=>({web:{uri}})),groundingSupports:sample.map((text,i)=>({segment:{text},groundingChunkIndices:[i]}))
    }}]});
    return Response.json({output:[{type:'message',content:[{type:'output_text',text,annotations:citations.map(c=>({
      type:'url_citation',url:c.url,end_index:c.after}))}]}]});
  }}),config.models,config);
  for(const selected of ['gpt-5.4','claude-opus-5-5','gemini-3.8-flash',':auto','unknown']){
    const plan=direct('Look up regional distances online');
    const view=await fetchVisual(plan,{signal:signal(),search:(q,s,subject)=>ask.search(q,s,selected,subject)});
    assert.deepEqual(view.panels[0].rows,[['North',27],['South',32]]);
    assert.equal(view.style,'bar');
    assert.deepEqual(view.attribution,[['North','2024','1'],['South','2024','2']]);
    const {body,url}=calls.at(-1);
    assert.equal(body.tools.length,1);
    assert.ok(body.tools[0].type?.startsWith('web_search')||body.tools[0].googleSearch);
    assert.ok(!JSON.stringify(body).includes('Shared meeting'));
    if(selected.startsWith('gemini'))assert.match(url,/gemini-3.8-flash/);
    else assert.equal(body.model,[':auto','unknown'].includes(selected)?'gpt-5.4':selected);
  }
});

test('uncited values, malformed data and unsafe links cannot create a chart',async()=>{
  const plan=direct('Look up bridge lengths online');
  const malformed=evidence(['A | 1,2 | km | 2025','B | 250 | km | 2025']);
  assert.equal(citedVisual(plan,malformed).style,'list');
  const bad=evidence(['North | 999 | km | 2024',...sample]);
  bad.citations[0].url='javascript:alert(1)';
  const result=citedVisual(plan,bad);
  assert.equal(result.panels[0].rows[0][1],27);
  assert.doesNotMatch(JSON.stringify(result),/999|javascript:/);
  const mixed=citedVisual(plan,evidence([sample[0],'South | 32 | days | 2024']));
  assert.equal(mixed.style,'list');
  await assert.rejects(fetchVisual(plan,{signal:signal(),search:async()=>({text:sample.join('\n'),citations:[]})}),/No cited/);
  const bare=citedVisual(plan,evidence(['A summary [Source](https://example.org/north)','Another finding.']));
  assert.equal(bare.items[0][2],'A summary');
});

test('a cited legend does not displace the requested chart or shift row citations',()=>{
  const plan=direct('Search the web for the populations of Canada, Mexico and the United States in 2023 and show a bar chart');
  assert.equal(plan.style,'bar');
  assert.equal(plan.title,'Populations of Canada, Mexico and the United States in 2023');
  assert.doesNotMatch(researchPrompt(plan),/and show a bar chart/i);
  const rows=['Canada | 40 | million people | 2023','Mexico | 129 | million people | 2023','United States | 335 | million people | 2023'];
  const caption='Mid-2023 population — each full block represents 10 million people.';
  const result=citedVisual(plan,evidence([rows[0],caption,...rows.slice(1)]));
  assert.equal(result.style,'bar');
  assert.deepEqual(result.panels[0].rows,[['Canada',40],['Mexico',129],['United States',335]]);
  assert.deepEqual(result.attribution,[['Canada','2023','1'],['Mexico','2023','1'],['United States','2023','2']]);
  for(const extra of ['Unknown | ? | million people | 2023','Revenue | 200 | USD | 2023']){
    assert.equal(citedVisual(plan,evidence([...rows,extra,caption])).style,'list');
  }
  assert.equal(citedVisual({...plan,style:'timeline'},evidence([...rows,caption])).items.length,4);
});

test('a cited pie can switch to a doughnut without re-querying or retaining inline markers',async()=>{
  const plan=direct('Look up a pie chart of the regional share of wind power online');
  const reply=evidence(['North | 40 | % | 2024 ([Source](https://example.org/north))','South | 60 | % | 2024 (reference)']);
  reply.citations[1].before=reply.text.indexOf('(reference)');
  const pie=await fetchVisual(plan,{signal:signal(),search:async()=>reply});
  assert.equal(pie.style,'pie');
  const donut=sourceFormat(pie,plan,'donut');
  assert.equal(donut.style,'donut');
  assert.deepEqual(donut.rows,[['North',40,'%'],['South',60,'%']]);
  assert.deepEqual(donut.attribution,[['North','2024','1'],['South','2024','2']]);
  assert.deepEqual(sourceFormat(donut,plan,'pie'),pie);
});

test('chronology, topics, numeric units and refresh metadata survive chart switches',async()=>{
  const plan=direct('Search online for annual tidal capacity');
  const result=await fetchVisual(plan,{signal:signal(),search:async()=>evidence(['2023 | 34 | MW | 2023','2024 | 41 | MW | 2024'])});
  assert.equal(result.style,'line');assert.equal(result.panels[0].name,'MW');
  assert.equal(sourceFormat(result,plan,'pie'),undefined);
  const table=sourceFormat(result,plan,'table');
  assert.equal(table.checkedAt,result.checkedAt);
  assert.equal(table.attribution.length,2);
  assert.equal(citedVisual(plan,evidence(['One | 12% | % | 2023','Two | 2% | % | 2023'])).panels[0].unit,'%');
});

test('a chart with its own figures stays in the room, including spoken requests and follow-ups',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const room=Object.assign(new Map(),{host:'h',chat:[]});
  const calls=[];
  const askShared=Object.assign(async()=>'',{search:async q=>{calls.push(q);return evidence();}});
  const bot=participantService({askShared,broadcast:()=>{},deliver:()=>{},shareEntry:(r,k,n,e)=>r[k].push(e)});
  const [host,guest]=['h','g'].map(id=>{const peer={room,id,name:id,state:{audio:true}};room.set(id,peer);return peer;});
  const {value:{id}}=bot.command(host,{op:'invite',model:'gpt-5.4'});
  t.after(()=>bot.command(host,{op:'remove',id}));
  const ask=question=>bot.command(guest,{op:'ask',id,question});
  const view=()=>bot.state(room).visual;
  ask('Search the web for wind capacity by region');await flush();
  assert.equal(calls.length,1);
  const expected=[['North',42],['South',58]];
  for(const q of [
    'show a bar chart of pilot signups. North 42, South 58.',
    'Could you show us a bar chart for pilot signups with North at 42 and South at 58?',
    'Graph pilot signups — North had forty-two and South had fifty-eight.',
    'Chart pilot signups: North 42, South 58',
    'Graph pilot signups with North: 42, South: 58, please.',
    'Plot pilot signups North had 42 and South had 58',
    'Show a bar chart of pilot signups. North 42 signups and South 58 signups.',
    'Show pilot signups as a bar chart. North 42, South 58.',
    'Show a bar chart of pilot signups North 42 South 58',
  ]){
    assert.equal(direct(q),undefined,q);
    ask(q);
    assert.equal(view().title,'Pilot signups',q);
    assert.equal(view().style,'bar',q);
    assert.deepEqual(view().panels[0].rows,expected,q);
  }
  ask('Change North to forty-five');
  ask('Put that in a table');
  assert.equal(view().style,'table');
  assert.deepEqual(view().panels[0].rows,[['North',45],['South',58]]);
  bot.caption(host,{text:'Hey Scout, show a bar chart of pilot signups. North had forty-two and South had fifty-eight.',type:'caption',at:Date.now()},{participant:id,utterance:'spoken'});
  t.mock.timers.tick(1100);await flush();
  assert.equal(view().style,'bar');
  assert.deepEqual(view().panels[0].rows,expected);
  assert.equal(calls.length,1);
  ask('Show a line chart of industry downloads from 2021 to 2024');await flush();
  assert.equal(calls.length,2);
  assert.doesNotMatch(calls[1],/pilot|North|South/i);
});

test('supplied data wins over feed keywords without hiding explicit research or historical periods',()=>{
  assert.equal(direct('Show a bar chart of population. Japan 125, Canada 40.'),undefined);
  assert.equal(direct('Show a bar chart of hires. Research 42, Sales 58.'),undefined);
  assert.equal(direct('Show a chart of web usage. Online 42, Offline 58.'),undefined);
  assert.equal(direct('Show a line chart of pilot signups. January 42, February 58.'),undefined);
  assert.equal(direct('Show a bar chart of population in Japan and Canada').kind,'world');
  assert.equal(direct('Search the web for a chart of pilot signups. North 42, South 58.').kind,'search');
  assert.equal(direct('Chart downloads in 2023 and 2024').kind,'search');
  assert.equal(direct('Show a chart of the S&P 500 and Nasdaq 100').kind,'search');
});

test('the model receives one isolated query for both peers and late results cannot replace a newer view',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const room=Object.assign(new Map(),{host:'h',chat:[]});
  const calls=[],events=[];
  const askShared=Object.assign(async()=>'',{search:(q,signal,model)=>new Promise(resolve=>calls.push({q,signal,model,resolve}))});
  const bot=participantService({askShared,broadcast:(r,k,e)=>events.push(e),deliver:(p,e)=>events.push(e),shareEntry:(r,k,n,e)=>r[k].push(e)});
  const [host,guest]=['h','g'].map(id=>{const peer={room,id,name:id,state:{audio:true}};room.set(id,peer);return peer;});
  const {value:{id}}=bot.command(host,{op:'invite',model:'gpt-5.4'});
  const ask=question=>bot.command(guest,{op:'ask',id,question});
  const say=(text,i)=>bot.caption(host,{text,type:'caption',at:Date.now()},{participant:id,utterance:String(i)});
  say('The confidential internal codename is Cascade',1);
  say('Hey Scout, compare wind power in Scotland and France online',2);t.mock.timers.tick(1100);
  assert.equal(calls.length,1);assert.equal(calls[0].model,'gpt-5.4');
  assert.doesNotMatch(calls[0].q,/Cascade|confidential|Hey Scout/);
  assert.equal(bot.state(room).visual.loading,true);
  ask('Compare wind power in Scotland and France online');assert.equal(calls.length,1);
  ask('Look up historic volcanoes online');assert.ok(calls[0].signal.aborted);
  calls[0].resolve(evidence());await flush();assert.ok(bot.state(room).visual.loading);
  calls[1].resolve(evidence());await flush();
  assert.equal(bot.state(room).visual.style,'bar');
  assert.equal(bot.command(guest,{op:'search-model',id,enabled:true},()=>{}).error!==undefined,true);
  assert.ok(bot.command(host,{op:'search-model',id,enabled:true}).error);
  ask('Refresh');calls[2].resolve(undefined);await flush();
  assert.ok(bot.state(room).visual.stale);
  ask('Refresh');bot.command(host,{op:'remove',id});
  assert.ok(calls[3].signal.aborted);calls[3].resolve(evidence());await flush();assert.equal(bot.state(room),null);
});

test('multi-dimensional web visuals require cited rows, consistent dimensions and valid candles',()=>{
  for(const [style,header,a,b] of [
    ['scatter','City | Area km2 | Residents','Alpha | 45 | 2100','Beta | 82 | 4320'],
    ['heat','Region | 2022 | 2023 | 2024','North | 40 | 38 | 52','South | 32 | 35 | 46'],
    ['candles','Period | Open | High | Low | Close','Mon | 20 | 26 | 19 | 22','Tue | 22 | 29 | 20 | 26']
  ]){
    const plan=direct('Search online for '+({heat:'a heatmap',scatter:'a scatter plot',candles:'an OHLC chart'})[style]+' of published figures');
    assert.equal(plan.style,style);
    const view=citedVisual(plan,evidence([header,a,b]));
    assert.equal(view.style,style);assert.equal(view.rows.length,2);
    assert.deepEqual(view.columns,header.split(' | '));
    const table=sourceFormat(view,plan,'table');
    assert.equal(table.panels.length,view.columns.length-1);
    assert.deepEqual(table.attribution,view.attribution);
    assert.equal(citedVisual(plan,evidence([header,a,'Other | n/a | 12'])),undefined);
    if(style==='candles')assert.equal(citedVisual(plan,evidence([header,a,'Sun | 22 | 10 | 20 | 25'])),undefined);
  }
});

test('only a host can opt in to bounded live web searches, which stop on request or failure',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const room=Object.assign(new Map(),{host:'host',chat:[]});
  const host={room,id:'host',state:{audio:false}},guest={room,id:'guest',state:{audio:false}};
  room.set('host',host);room.set('guest',guest);
  let count=0,failed=false;
  const askShared=Object.assign(async()=>'',{search:async()=>{count++;return failed?null:evidence();}});
  const bot=participantService({askShared,broadcast:()=>{},deliver:()=>{},shareEntry:(r,k,n,e)=>r[k].push(e)});
  const {value:{id}}=bot.command(host,{op:'invite'});
  const ask=async(peer,question)=>{bot.command(peer,{op:'ask',id,question});await flush();};
  const minute=async()=>{t.mock.timers.tick(60001);await flush();};
  await ask(guest,'Search online for river lengths');
  const first=bot.state(room).visual.id;
  await ask(guest,'Keep this updated');await minute();assert.equal(count,1);
  await ask(host,'Keep this updated');await minute();assert.equal(count,2);
  assert.equal(bot.state(room).visual.id,first);
  await ask(host,'Stop live updates');await minute();assert.equal(count,2);
  await ask(host,'Start live updates');
  for(let i=0;i<7;i++)await minute();
  assert.equal(count,7);
  await ask(host,'Keep it live');failed=true;
  await minute();await minute();assert.equal(count,8);assert.equal(bot.state(room).visual.stale,true);
});

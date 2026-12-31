import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {createWorkspaceHandler} from '../server.mjs';
import {createScoutHandler} from '../server/scout/scout-server.mjs';

test('Scout routes OpenAI and Claude through the same selected-file and artifact tools',async()=>{
  const context=JSON.stringify({files:[{id:'budget',name:'Budget'}]});
  const handler=createWorkspaceHandler({
    apiKey:'test-openai',anthropicKey:'test-claude',models:['gpt-6.2-sol','claude-opus-5-5'],
    async queryModel(url,request){
      const payload=JSON.parse(request.body);
      if(payload.model==='gpt-6.2-sol'){
        assert.equal(url,'https://api.openai.com/v1/responses');
        assert(payload.input.at(-1).content.includes(context));
        return Response.json({output:[{type:'function_call',name:'read_workspace_files',arguments:'{"ids":["budget"]}'}]});
      }
      assert.equal(url,'https://api.anthropic.com/v1/messages');
      assert.equal(request.headers['x-api-key'],'test-claude');
      assert.deepEqual(payload.output_config,{effort:'low'});
      assert(payload.messages.at(-1).content[0].text.includes(context));
      assert(payload.tools.some(tool=>tool.name==='compose_workspace_file' && tool.input_schema));
      if(payload.messages.at(-1).content[0].text.endsWith('Incomplete draft')){
        return Response.json({stop_reason:'max_tokens',content:[{type:'tool_use',name:'compose_workspace_file',
          input:{title:'Partial draft',sections:[{heading:'Overview',body:'Unfinished'}]}}]});
      }
      return Response.json({content:[{type:'tool_use',name:'compose_workspace_file',
        input:{title:'Budget summary',sections:[{heading:'Overview',body:'Quarterly planning'}]}}],
        usage:{input_tokens:18,output_tokens:5}});
    }
  });
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const models=await (await fetch(base+'/api/assistant/models')).json();
    assert.deepEqual(models.models,['gpt-6.2-sol','claude-opus-5-5']);
    async function ask(model){
      const response=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model,context,messages:[{role:'user',content:'Summarize the selected budget'}],allowRead:true,allowActions:true,artifactType:'Doc'})});
      const result=await response.json();
      assert.equal(response.status,200,JSON.stringify(result));
      return result;
    }
    assert.deepEqual(await ask('gpt-6.2-sol'),{readFiles:['budget']});
    assert.equal((await ask('claude-opus-5-5')).draft.title,'Budget summary');
    const truncated=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:'claude-opus-5-5',context,messages:[{role:'user',content:'Incomplete draft'}],allowActions:true,artifactType:'Doc'})});
    assert.equal(truncated.status,502);
    assert.match((await truncated.json()).error,/ran out of room/);
    const usage=await (await fetch(base+'/api/assistant/usage?days=30')).json();
    assert.equal(usage.rows.find(row=>row.model==='claude-opus-5-5').input,18);
    const toolTotals=new Map();
    for(const {tool,calls} of usage.tools)toolTotals.set(tool,(toolTotals.get(tool) || 0)+calls);
    assert.equal(toolTotals.get('read_workspace_files'),1);
    assert.equal(toolTotals.get('compose_workspace_file'),2);
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('older guest clients receive the model’s final answer after a clock tool call',async()=>{
  const calls=[];
  const handler=createScoutHandler({anthropicKey:'fixture',models:['claude-opus-5-5'],queryModel:async(url,options)=>{
    const body=JSON.parse(options.body);
    calls.push(body);
    return Response.json({content:body.tools.some(tool=>tool.name==='get_current_time') ?
      [{type:'tool_use',name:'get_current_time',input:{zones:['Europe/Paris']}}] :
      [{type:'text',text:'A reply written by the provider using the clock reading.'}]});
  }});
  const body={model:'claude-opus-5-5',context:'',messages:[{role:'user',content:'what time is it?'}]};
  const response=await handler({method:'POST',headers:{'content-type':'application/json','x-vercel-ip-timezone':'Europe/Paris'},
    scoutGuest:true,body},new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
  assert.deepEqual(response,{status:200,value:{text:'A reply written by the provider using the clock reading.'}});
  assert.equal(calls.length,2);
  assert.match(calls[0].system,/user’s time zone is Europe\/Paris/);
  assert.doesNotMatch(calls[0].system,/Clock readings:|Current UTC time:/);
  assert.match(calls[1].system,/Clock readings: Europe\/Paris = .+\d:\d{2}/);
});

test('unanswered messages stay in history when the next question changes subject',async()=>{
  for(const model of ['claude-opus-5-5','gpt-6.2-sol']){
    let sent;
    const handler=createScoutHandler({anthropicKey:'fixture',apiKey:'fixture',models:[model],queryModel:async(url,options)=>{
      sent=JSON.parse(options.body);
      return Response.json({content:[{type:'text',text:'From the model'}],output:[{content:[{type:'output_text',text:'From the model'}]}]});
    }});
    const messages=[{role:'user',content:'Remember my favorite number.'},{role:'assistant',content:'Which number?'},
      {role:'user',content:'What time is it?'},{role:'user',content:'what 14 squared'}];
    const body={model,context:'',messages};
    const result=await handler({method:'POST',headers:{'content-type':'application/json'},body},new EventEmitter(),
      '/api/assistant',(status,value)=>({status,value}));
    assert.equal(result.value.text,'From the model');
    const turns=sent.messages || sent.input;
    assert.deepEqual(turns.map(turn=>turn.role),['user','assistant','user']);
    const final=turns.at(-1).content;
    const text=typeof final==='string'?final:final[0].text;
    assert.match(text,/Earlier unanswered messages.+What time is it\?/s);
    assert.ok(text.endsWith('User request:\nwhat 14 squared'));
  }
});

test('Scout supplies real zoned clocks and isolates cited searches from conversation data',async()=>{
  let sent,answer;
  const handler=createScoutHandler({apiKey:'fixture',anthropicKey:'fixture',models:['gpt-6.2-sol','claude-opus-5-5'],
    queryModel:async(url,req)=>{sent=JSON.parse(req.body);return Response.json(answer);}});
  const call=(model,extra={},guest=false)=>handler({method:'POST',headers:{'content-type':'application/json'},scoutGuest:guest,
    body:{model,context:'private workspace',messages:[{role:'user',content:'private conversation'}],timeZone:'America/New_York',clockFollowup:true,...extra}},
    new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
  answer={content:[{type:'tool_use',name:'get_current_time',input:{zones:['Asia/Kathmandu','Europe/London']}}]};
  const clock=await call('claude-opus-5-5',{},true);
  assert.deepEqual(clock.value.clockZones,['Asia/Kathmandu','Europe/London']);
  assert.equal(clock.value.text,undefined);
  answer={content:[{type:'text',text:'Clock result.'}]};
  await call('claude-opus-5-5',clock.value,true);
  assert.match(sent.system,/Asia\/Kathmandu = .+Europe\/London = /);
  assert.match(sent.system,/user’s time zone is America\/New_York/);
  assert.ok(!sent.tools.some(tool=>tool.name==='get_current_time'));

  const text='IANA publishes the database.',url='https://www.iana.org/time-zones',title='Time Zone Database';
  answer={output:[{type:'message',content:[{type:'output_text',text,annotations:[
    {type:'url_citation',url,title,start_index:0,end_index:text.length},
    {type:'url_citation',url:'javascript:void(0)',title:'Invalid'}
  ]}]}]};
  const web=await call('gpt-6.2-sol',{webQuery:'Find the public IANA page.'});
  assert.equal(sent.input,'Find the public IANA page.');
  assert.deepEqual(sent.tool_choice,{type:'web_search'});
  assert.deepEqual(web.value,{text,webCitations:[{url,title,after:text.length}]});
  answer={content:[{type:'text',text:'Unsupported guess.'}]};
  const uncited=await call('claude-opus-5-5',{webQuery:'Look it up'},true);
  assert.equal(uncited.status,502);
  assert.ok(!JSON.stringify(sent).includes('private'));
  assert.equal(sent.tools[0].max_uses,8);
});

test('guests can use the same model, context, file reads and selection edits as members',async()=>{
  let sent,answer;
  const model='claude-opus-5-5';
  const handler=createScoutHandler({anthropicKey:'fixture',apiKey:'fixture',models:[model,'gpt-6.2-sol'],
    queryModel:async(url,options)=>{sent=JSON.parse(options.body);return Response.json(answer);}});
  const request=(method,path,body)=>handler({method,url:path,headers:{'content-type':'application/json'},
    workspaceAccount:'guest-fixture',scoutGuest:true,body},new EventEmitter(),path,(status,value)=>({status,value}));
  const models=await request('GET','/api/assistant/models');
  assert.deepEqual(models.value.models,[model,'gpt-6.2-sol']);
  const messages=Array.from({length:15},(_,i)=>({role:i%2?'assistant':'user',content:i===0?'x'.repeat(2000):'Turn '+i}));
  const payload={model,context:'Selected file contents',messages,allowActions:true,allowRead:true,
    images:['data:image/jpeg;base64,YQ==']};
  answer={content:[{type:'tool_use',name:'read_workspace_files',input:{ids:['budget']}}]};
  const read=await request('POST','/api/assistant',payload);
  assert.deepEqual(read.value,{readFiles:['budget']});
  assert.equal(sent.messages.length,15);
  assert.ok(JSON.stringify(sent.messages[0]).includes(messages[0].content));
  assert.match(JSON.stringify(sent.messages.at(-1)),/Selected file contents/);
  assert.ok(sent.messages.at(-1).content.some(part=>part.type==='image'));
  assert.ok(sent.tools.some(tool=>tool.name==='run_workspace_actions'));
  answer={content:[{type:'tool_use',name:'search_connected_app',input:{app:'gmail',query:'launch'}}]};
  const app=await request('POST','/api/assistant',{...payload,connectedApps:['gmail']});
  assert.deepEqual(app.value,{appSearch:{app:'gmail',query:'launch'}});
  for(const search of [{app:'gmail',query:'launch',page:42,unreadOnly:true},{app:'outlook',query:'',unreadOnly:true,allPages:true},
    {app:'notion',query:'launch',page:1}]){
    answer={content:[{type:'tool_use',name:'search_connected_app',input:search}]};
    const result=await request('POST','/api/assistant',{...payload,connectedApps:['gmail','outlook','drive','onedrive','onenote','notion']});
    assert.deepEqual(result.value,{appSearch:search});
  }
  assert.equal((await request('POST','/api/assistant',payload)).status,502);
  answer={content:[{type:'tool_use',name:'edit_office_selection',input:{replacement:[['New value']]}}]};
  const edit=await request('POST','/api/assistant',{...payload,selectionKind:'cells'});
  assert.deepEqual(edit.value,{selectionEdit:{replacement:[['New value']]}});
});

test('cutoffs cannot become answers or tool requests on any provider',async()=>{
  for(const model of ['gpt-6.2-sol','claude-opus-5-5','gemini-3.8-flash']){
    const handler=createScoutHandler({apiKey:'test',anthropicKey:'test',geminiKey:'test',models:[model],
      queryModel:async()=>Response.json(model.startsWith('gpt')?
        {status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output:[{content:[{type:'output_text',text:'partial'}]}]}:
        model.startsWith('claude')?{stop_reason:'max_tokens',content:[{type:'text',text:'partial'}]}:
        {candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'partial'}]}}]})});
    const body={model,context:'{}',messages:[{role:'user',content:'Tell me a story'}]};
    const result=await handler({method:'POST',headers:{'content-type':'application/json'},body},new EventEmitter(),
      '/api/assistant',(status,value)=>({status,value}));
    assert.equal(result.status,502);
    assert.equal(result.value.incomplete,true);
    assert.equal(result.value.text,undefined);
  }
});

test('suite tools use the same permissions and calendar lookup on all three providers', async()=>{
  for(const model of ['gpt-6.2-sol','claude-opus-5-5','gemini-3.8-flash']){
    let tools;
    const name='inspect_suite',args={source:'calendar',start:'2030-01-01',end:'2030-01-02',id:''};
    const handler=createScoutHandler({apiKey:'fixture',anthropicKey:'fixture',geminiKey:'fixture',models:[model],
      queryModel:async(url,options)=>{
        const payload=JSON.parse(options.body);
        tools=(payload.tools[0]?.functionDeclarations || payload.tools).map(tool=>tool.name);
        return Response.json({
          output:[{type:'function_call',name,arguments:JSON.stringify(args)}],
          content:[{type:'tool_use',name,input:args}],
          candidates:[{content:{parts:[{functionCall:{name,args}}]}}]
        });
      }});
    for(const allowActions of [false,true]){
      const body={model,context:'{}',suiteAgent:true,allowActions,allowFileEdit:true,messages:[{role:'user',content:'Check my calendar'}]};
      const result=await handler({method:'POST',headers:{'content-type':'application/json'},body},new EventEmitter(),
        '/api/assistant',(status,value)=>({status,value}));
      assert.deepEqual(result,{status:200,value:{inspect:args}},model);
      for(const action of ['edit_workspace_file','connected_action','run_workspace_actions'])
        assert.equal(tools.includes(action),allowActions,model+' '+action);
    }
  }
});

test('Briq records account usage across Scout instances without exposing another account',async()=>{
  const {scoutAccountUsage}=await import('../server/scout/scout-account-usage.mjs');
  const rows=new Map();
  const store={
    async read(key){return structuredClone(rows.get(key));},
    async write(key,value,{ifMatch}){
      const entry=rows.get(key);
      if(entry?.etag!==ifMatch)throw Object.assign(Error('The entry changed.'),{status:412});
      rows.set(key,{value:structuredClone(value),etag:(ifMatch || 0)+1});
    }
  };
  const model='fixture-model';
  const answer=()=>createScoutHandler({apiKey:'fixture',models:[model],queryModel:async()=>Response.json({
    output:[{type:'message',content:[{type:'output_text',text:'Recorded response.'}]}],
    usage:{input_tokens:24,output_tokens:10}
  })});
  const run=(handler,account,path,body)=>handler({
    method:body?'POST':'GET',url:path+'?days=30',headers:{'content-type':'application/json'},
    workspaceAccount:account,scoutAccountUsage:scoutAccountUsage(store,account),body
  },new EventEmitter(),path,(status,value)=>({status,value}));
  const prompt={model,context:'',messages:[{role:'user',content:'A billing fixture'}]};
  const responses=await Promise.all([run(answer(),'owner','/api/assistant',prompt),run(answer(),'owner','/api/assistant',prompt)]);
  assert.ok(responses.every(result=>result.status===200));
  await scoutAccountUsage(store,'owner').record({
    day:new Date().toISOString().slice(0,10),model,requests:1,measured:0,input:0,output:0,cached:0,reasoning:0
  },new Map([['read_workspace_files',2]]));
  const usage=await run(answer(),'owner','/api/assistant/usage');
  assert.equal(usage.value.scope,'account');
  assert.equal(usage.value.rows.length,1);
  const [{requests,measured,input,output}]=usage.value.rows;
  assert.deepEqual({requests,measured,input,output},{requests:3,measured:2,input:48,output:20});
  assert.deepEqual(usage.value.tools.map(({tool,calls})=>({tool,calls})),[{tool:'read_workspace_files',calls:2}]);
  assert.deepEqual((await run(answer(),'other','/api/assistant/usage')).value,{scope:'account',rows:[],tools:[]});
});

test('connected Scout Chat and calls check plain answers once without replaying tools',async()=>{
  for(const voiceCall of [false,true]){
    const calls=[];
    const handler=createScoutHandler({apiKey:'fixture',models:['gpt-6.2-sol'],queryModel:async(url,options)=>{
      const body=JSON.parse(options.body);
      calls.push(body);
      const text=calls.length===1?'12 + 4 = 18':'12 + 4 = 16';
      return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
    }});
    const body={voiceCall,model:'gpt-6.2-sol',context:'',messages:[{role:'user',content:'Reconcile the budget numbers 12 and 4.'}]};
    const response=await handler({method:'POST',headers:{'content-type':'application/json'},
      scoutGuest:true,body},new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
    assert.deepEqual(response,{status:200,value:{text:'12 + 4 = 16'}});
    assert.equal(calls.length,2);
    assert.match(calls[0].instructions,/Reconcile figures and units/);
    assert.match(calls[1].instructions,/independent decimal check/);
    assert.equal(calls[1].tools,undefined);
  }
});

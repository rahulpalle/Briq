import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {agentToolbox,cleanWorkspace,runAgent} from '../server/agents/agent-runtime.mjs';
import {formatFor,readApp} from '../server/agents/agent-apps.mjs';
import {pageText} from '../server/agents/agent-web.mjs';

const workspace=cleanWorkspace({tasks:[{id:'t1',title:'Confirm venue',board:'Launch',status:'To do'}]});
const answer=text=>Response.json({output:[{type:'message',role:'assistant',id:'msg',content:[{type:'output_text',text}]}]});
let serial=0;
const use=(name,args)=>Response.json({output:[{type:'reasoning',id:'rs'+serial,encrypted_content:'opaque',summary:[]},
  {type:'function_call',call_id:'c'+(++serial),name,arguments:JSON.stringify(args)}]});
function model(script,name='fixture'){
  const calls=[];
  const scout=createScoutHandler({apiKey:'fixture',anthropicKey:'fixture',geminiKey:'fixture',models:[name],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);calls.push(payload);return script(payload,calls.length);
  }});
  return {calls,scout,run:extra=>runAgent({scout,model:name,prompt:'Brief me',workspace,...extra})};
}

test('Lookup results return as native tool turns',async()=>{
  const m=model((payload,n)=>n===1?use('list_tasks',{status:'open',query:''}):answer('Done'));
  assert.equal((await m.run()).text,'Done');
  const [,reasoning,call,output]=m.calls[1].input;
  assert.equal(m.calls[1].input[0].content,m.calls[0].input[0].content);
  assert.equal(reasoning.type,'reasoning');
  assert.equal(output.type,'function_call_output');
  assert.equal(output.call_id,call.call_id);
  assert.match(output.output,/Confirm venue/);
});

test('Repeated lookups stop early and lookups end with tools disabled',async()=>{
  const m=model(payload=>payload.tool_choice==='none'?answer('Done'):use('list_tasks',{status:'open',query:''}));
  const result=await m.run();
  assert.equal(result.steps.length,3);
  assert.match(m.calls[2].input.at(-1).output,/already made this lookup/);
  assert.ok(m.calls[3].tools.length);
  const busy=model((payload,n)=>payload.tool_choice==='none'?answer('Done'):use('list_tasks',{status:'open',query:'q'+n}));
  assert.equal((await busy.run()).steps.length,12);
});

test('Claude and Gemini use native turns and fall back to text when refused',async()=>{
  const args={status:'open',query:''};
  for(const refuse of [false,true]){
    const claude=model((payload,n)=>{
      if(n===1)return Response.json({content:[{type:'tool_use',id:'tu1',name:'list_tasks',input:args}]});
      const last=payload.messages.at(-1).content[0];
      if(refuse && last.type==='tool_result')return Response.json({error:{}},{status:400});
      assert.equal(last.type,refuse?'text':'tool_result');
      return Response.json({content:[{type:'text',text:JSON.stringify(last).includes('Confirm venue')?'ok':'missing'}]});
    },'claude-opus-5-5');
    assert.equal((await claude.run()).text,'ok');
    const gemini=model((payload,n)=>{
      if(n===1)return Response.json({candidates:[{content:{parts:[{functionCall:{name:'list_tasks',args},thoughtSignature:'sig'}]}}]});
      const last=payload.contents.at(-1).parts[0];
      if(refuse && last.functionResponse)return Response.json({error:{}},{status:400});
      assert.equal(Boolean(last.functionResponse),!refuse);
      return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(last).includes('Confirm venue')?'ok':'missing'}]}}]});
    },'gemini-3.8-flash');
    assert.equal((await gemini.run()).text,'ok');
  }
});

test('Custom agent chat carries native results into later actions',async()=>{
  const m={calls:[]};
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],fetchPage:async()=>new Response('Page body',{headers:{'content-type':'text/plain'}}),
    queryModel:async(url,opts)=>{m.calls.push(JSON.parse(opts.body));return m.calls.length===1?use('read_web_page',{url:'https://example.com/a',from:1,find:''}):use('request_web_search',{query:'more',continueTask:true});}});
  const result=await scout({method:'POST',headers:{'content-type':'application/json'},body:{model:'fixture',context:'',agentTools:{},messages:[{role:'user',content:'Read https://example.com/a'}]}},
    new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
  assert.equal(result.value.webQuery,'more');
  assert.match(m.calls[1].input.at(-1).output,/Page body/);
});

test('A failed search or named page holds automatic delivery',async()=>{
  const delivery={kind:'email',limit:2000};
  const search=model((payload,n)=>typeof payload.input==='string'?new Response('',{status:500}):n===1?use('search_web',{query:'news'}):answer('No news found.'));
  assert.equal((await search.run({delivery})).incomplete,true);
  const page=prompt=>model((payload,n)=>n===1?use('read_web_page',{url:'https://example.com/a',from:1,find:''}):answer('Unavailable'))
    .run({delivery,prompt,fetchPage:async()=>new Response('',{status:403})});
  assert.equal((await page('Read https://example.com/a')).incomplete,true);
  assert.equal((await page('Brief me')).incomplete,false);
});

test('Draft replies stay in their thread and wrapped results are recovered',async()=>{
  const mail=cleanWorkspace({mail:[{id:'gmail:m1',box:'b1',from:'Lee',address:'lee@example.com',subject:'Pricing',at:1}]});
  const bundle={text:'Two drafts.',send:[{kind:'email',to:'Lee <lee@example.com>',subject:'Re: Pricing',body:'Hi'},
    {kind:'email',to:'other@example.com',subject:'Fwd: Pricing',body:'Hi',replyTo:'e1',thread:{id:'gmail:forged',to:'x'}}]};
  const m=model((payload,n)=>n===1?use('read_mail',{query:'',page:1}):answer('Here you go:\n```json\n'+JSON.stringify(bundle)+'\n```'));
  const {send}=JSON.parse((await m.run({workspace:mail})).text);
  assert.deepEqual(send[0].thread,{id:'gmail:m1',box:'b1',to:'lee@example.com'});
  assert.equal(send[1].thread,undefined);
});

test('A single calendar date covers that day',()=>{
  const box=agentToolbox(cleanWorkspace({events:[{id:'e',title:'Sync',when:'2026-12-28T10:00'}]}),[],[]);
  assert.equal(box.call('read_calendar',{start:'2026-12-28',end:'2026-12-28'},'2026-12-28').total,1);
});

test('Large GitHub repositories are read in pages',async()=>{
  const now=Date.parse('2026-12-28T12:00:00Z'),at=new Date(now-3600000).toISOString();
  const fetchPage=async target=>{
    const url=new URL(target),size=Number(url.searchParams.get('per_page'));
    return Response.json(Array.from({length:size},(_,i)=>({number:(Number(url.searchParams.get('page')||1)-1)*size+i+1,state:url.searchParams.get('state')==='open'?'open':'closed',created_at:at,merged_at:at,updated_at:at,body:'x'.repeat(24000)})));
  };
  const out=await readApp('github',{repo:'o/r',key:'k'},{fetchPage,now:()=>now},{topic:'pull_requests',period:'last_7_days'});
  assert.equal(out.merged,160);assert.ok(out.note);
});

test('Delivered text fits each destination',()=>{
  const body='## News\n**Shipped** today. [ESA](https://esa.int/a_(b))';
  assert.equal(formatFor({kind:'email'},body),'News\nShipped today. ESA: https://esa.int/a_(b)');
  assert.equal(formatFor({kind:'app',type:'slack'},body),'*News*\n*Shipped* today. ESA: https://esa.int/a_(b)');
  assert.equal(formatFor({kind:'app',type:'discord'},body),body);
});

test('Broken markup is read in bounded time',()=>{
  const start=Date.now();
  pageText('<a b=">'.repeat(60000)+'<head>'.repeat(60000));
  assert.ok(Date.now()-start<3000);
});

test('GitHub does not count repeated or shifted pages twice',async()=>{
  const now=Date.parse('2026-12-28T12:00:00Z'),at=new Date(now-3600000).toISOString();
  for(const overlap of [1,40]){
    let calls=0;
    const fetchPage=async()=>{
      calls++;
      const count=calls===1||overlap===40?40:6;
      return Response.json(Array.from({length:count},(_,i)=>({number:(calls===1?0:40-overlap)+i+1,created_at:at})));
    };
    const result=await readApp('github',{repo:'o/r',key:'k'},{fetchPage,now:()=>now},{topic:'issues',period:'last_7_days'});
    assert.equal(result.opened,overlap===40?40:45);
    assert.match(result.note,/overlapped/);
    assert.equal(calls,2);
  }
});

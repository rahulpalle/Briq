import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {handleConnectedApp} from '../server/integrations/cloud-apps.mjs';
import {providerBridge} from '../server/agents/agent-providers.mjs';

const source=readFileSync(new URL('../src/features/scout/scout-agent.js',import.meta.url),'utf8');
const send=accountRequest=>runInNewContext(source.slice(source.indexOf('async function scoutSendDraft('),
  source.indexOf('async function scoutExternal('))+'\nscoutSendDraft',{accountRequest,AbortSignal,setTimeout:fn=>fn()});
const message={to:['a@example.test'],subject:'Check',body:'One copy',connectionId:'box',returnMessageId:true};
for(const provider of ['gmail','outlook']){
  const google=provider==='gmail';
  function fixture(){
    let identifier,mode='lost';
    const requests=[];
    const upstream=async(address,{method,headers,body})=>{
      const url=new URL(address);
      requests.push([method,url.pathname]);
      if(method==='POST' && url.pathname.endsWith('/send')){
        if(mode==='accepted')return new Response(null,{status:202});
        throw new Error('Lost response');
      }
      if(method==='POST'){
        if(google){
          const raw=Buffer.from(JSON.parse(body).message.raw,'base64url').toString();
          identifier=raw.match(/^Message-ID: (<[^>]+>)/m)[1];
          return Response.json({id:'draft',message:{id:'draft-message'}});
        }
        assert.equal(headers.Prefer,'IdType="ImmutableId"');
        return Response.json({id:'stable'});
      }
      if(google){
        if(url.pathname.endsWith('/messages')){
          assert.equal(url.searchParams.get('q'),'rfc822msgid:'+identifier);
          assert.equal(url.searchParams.get('labelIds'),'SENT');
          return Response.json({messages:mode==='duplicate'?[{id:'one'},{id:'two'}]:[{id:'sent'}]});
        }
        assert(url.pathname.endsWith('/messages/sent'));
        return Response.json({id:'sent',labelIds:[mode==='draft'?'DRAFT':'SENT'],
          payload:{headers:[{name:'Message-Id',value:mode==='other'?'wrong':identifier}]}});
      }
      assert(url.pathname.endsWith('/mailFolders/sentitems/messages/stable'));
      assert.equal(headers.Prefer,'IdType="ImmutableId"');
      return Response.json({id:mode==='other'?'wrong':'stable',isDraft:mode==='draft',sentDateTime:'2026-12-01T10:00:00Z'});
    };
    async function post(_,action,data,signal,workspaceAccount='owner',box='box'){
      const req=Object.assign([Buffer.from(JSON.stringify(data))],{method:'POST',workspaceAccount});
      return handleConnectedApp(provider,action,req,null,new URL('http://localhost/'+action),
        {token:'test',connectionId:box},upstream,(_,v)=>v,'test-secret');
    }
    return {requests,post,setMode:v=>{mode=v;}};
  }
  test(provider+' uses only read calls after an ambiguous send and checks immutable receipt identity',async()=>{
    const {post,requests,setMode}=fixture();
    const draft=await post(provider,'draft',message);
    assert.ok(draft.lookup);
    const receipt=await send(post)(provider,'box',draft);
    assert.equal(receipt.recovered,true);
    assert.equal(receipt.messageId,google?'sent':'stable');
    assert.deepEqual(requests.map(([method])=>method),google?['POST','POST','GET','GET']:['POST','POST','GET']);
    const query={id:draft.id,lookup:draft.lookup,connectionId:'box'};
    const before=requests.length;
    for(const args of [[{...query,id:'other'}],[{...query,lookup:'x'+draft.lookup}],[query,undefined,'other'],
      [{...query,connectionId:'second'},undefined,'owner','second']])
      await assert.rejects(post(provider,'send-status',...args),/Invalid send lookup/);
    assert.equal(requests.length,before);
    for(const mode of google?['other','draft','duplicate']:['other','draft']){
      setMode(mode);
      assert.equal((await post(provider,'send-status',query)).ok,false);
    }
    await assert.rejects(send(post)(provider,'box',draft),/couldn’t confirm/);
    assert.equal(requests.filter(([,p])=>p.endsWith('/send')).length,2);
  });
  test(provider+' read-only recovery tolerates indexing delay and stops on access denial',async()=>{
    for(const deny of [false,true]){
      const calls=[];
      const task=send(async(_,action)=>{
        calls.push(action);
        if(action==='send')return {ok:true};
        if(deny)throw Object.assign(Error('Denied'),{status:403});
        if(calls.length===2)return {ok:false};
        return {ok:true,recovered:true,messageId:'copy'};
      })(provider,'box',{id:'draft',lookup:'signed'});
      if(deny)await assert.rejects(task,/couldn’t confirm/);
      else assert.equal((await task).messageId,'copy');
      assert.deepEqual(calls,deny?['send','send-status']:['send','send-status','send-status']);
    }
  });
  test(provider+' background agent recovers a lost response without replaying the send',async()=>{
    const {post,requests}=fixture();
    const bridge=providerBridge({origin:'http://localhost',handle:async(req,res,path)=>{
      if(path.endsWith('/status'))return res.end(JSON.stringify({[provider]:{mailboxes:[{connectionId:'box'}]}}));
      let body='';
      for await(const chunk of req)body+=chunk;
      res.end(JSON.stringify(await post(provider,path.split('/').at(-1),JSON.parse(body))));
    }})('owner');
    const receipt=await bridge.sendMail({provider,box:'box',to:message.to},message);
    assert.equal(receipt.recovered,true);
    assert.equal(requests.filter(([,p])=>p.endsWith('/send')).length,1);
  });
}

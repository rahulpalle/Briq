import test from 'node:test';
import assert from 'node:assert/strict';
import {handleConnectedApp} from '../server/integrations/cloud-apps.mjs';

for (const provider of ['gmail', 'outlook']) {
  test(provider+' Scout preview follows the sent message, not the draft container',async()=>{
    const google=provider==='gmail';
    const upstream=async(url,options)=>{
      if(url.endsWith('/send'))return google?Response.json({id:'sent-id'}):new Response(null,{status:202});
      if(!google)assert.equal(options.headers.Prefer,'IdType="ImmutableId"');
      return Response.json(google?{id:'draft-id',message:{id:'draft-mail-id'}}:{id:'stable-id'});
    };
    function post(action,data){
      const req=Object.assign([Buffer.from(JSON.stringify({...data,returnMessageId:true}))],{method:'POST'});
      return handleConnectedApp(provider,action,req,null,new URL('http://localhost/'+action),
        {connectionId:'mailbox',token:'test'},upstream,(_status,result)=>result,'test-secret');
    }
    const draft=await post('draft',{to:['recipient@example.test'],subject:'Agenda',body:'Confirmed',html:false});
    assert.equal(draft.messageId,google?'draft-mail-id':'stable-id');
    const sent=await post('send',{id:draft.id});
    assert.equal(sent.messageId,google?'sent-id':'stable-id');
  });

  test(provider+' unread-only inbox pages filter read items and keep continuations scoped',async()=>{
    const google=provider==='gmail',urls=[];
    const upstream=async target=>{
      const url=new URL(target);
      urls.push(url);
      if(!google)return Response.json({value:[{id:'read',isRead:true},{id:'unread',isRead:false}],
        '@odata.nextLink':'https://graph.microsoft.com/v1.0/me/messages?$skip=2'});
      if(url.pathname.endsWith('/messages'))return Response.json({messages:[{id:'read'},{id:'unread'}],nextPageToken:'more'});
      const id=url.pathname.split('/').at(-1);
      return Response.json({id,labelIds:id==='unread'?['UNREAD']:[],payload:{headers:[]}});
    };
    const url=new URL('http://localhost/list?unread=1');
    const page=()=>handleConnectedApp(provider,'list',{method:'GET',workspaceAccount:'user'},null,url,
      {connectionId:'mailbox',token:'test'},upstream,(_status,result)=>result,'test-secret');
    const first=await page();
    assert.deepEqual(first.items.map(row=>row.id),['unread']);
    if(google)assert.deepEqual(urls[0].searchParams.getAll('labelIds'),['INBOX','UNREAD']);
    else assert.equal(urls[0].searchParams.get('$filter'),'isRead eq false');
    url.searchParams.set('cursor',first.next);
    url.searchParams.delete('unread');
    await assert.rejects(page(),/Invalid mailbox continuation/);
  });
  test(provider + ' resumes the same mailbox on another server instance', async () => {
    const google = provider === 'gmail';
    const urls = [];
    const upstream = async url => {
      urls.push(new URL(url));
      return Response.json(google ? {messages:[],nextPageToken:'page-two'} :
        {value:[], '@odata.nextLink':'https://graph.microsoft.com/v1.0/me/messages?$skip=25'});
    };
    const page = (url,connectionId) => handleConnectedApp(provider,'list',
      {method:'GET',workspaceAccount:'test-user'},null,url,{connectionId, token:'test-token'},
      upstream,(_status,result)=>result,'test-server-secret');
    const url = new URL('http://localhost/list?folder=inbox');
    const first = await page(url,'test-mailbox');
    url.searchParams.set('cursor',first.next);
    await page(url,'test-mailbox');
    assert.equal(urls[1].searchParams.get(google?'pageToken':'$skip'),google?'page-two':'25');
    await assert.rejects(page(url,'other-mailbox'),/Invalid mailbox continuation/);
    assert.equal(urls.length,2);
  });
}

test('Outlook filters unread keyword searches without losing a continuation on a read-only page',async()=>{
  const upstream=async target=>{
    const url=new URL(target);
    if(url.searchParams.has('$skip'))return Response.json({value:[{id:'second',isRead:false}]});
    assert.equal(url.searchParams.get('$search'),'"Launch"');
    assert.ok(!url.searchParams.has('$filter'));
    return Response.json({value:[{id:'first',isRead:true}],'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/messages?$skip=1'});
  };
  const url=new URL('http://localhost/list?unread=1&q=Launch');
  const page=()=>handleConnectedApp('outlook','list',{method:'GET',workspaceAccount:'user'},null,url,
    {connectionId:'mailbox',token:'test'},upstream,(_status,result)=>result,'test-secret');
  const first=await page();
  assert.deepEqual(first.items,[]);
  url.searchParams.set('cursor',first.next);
  assert.deepEqual((await page()).items.map(m=>m.id),['second']);
});

test('Gmail list pages do not fetch full bodies for short previews', async () => {
  const requests = [];
  const upstream = async url => {
    const format = new URL(url).searchParams.get('format');
    requests.push(format);
    return Response.json(format
      ? {id:'one',snippet:'Short preview',payload:{headers:[]},internalDate:'1797612360000'}
      : {messages:[{id:'one'}]});
  };
  const page = await handleConnectedApp('gmail','list',
    {method:'GET',workspaceAccount:'test-user'},null,new URL('http://localhost/list?folder=inbox'),
    {connectionId:'test-mailbox',token:'test-token'},upstream,(_status,result)=>result,'test-server-secret');
  assert.equal(page.items[0].preview,'Short preview');
  assert.deepEqual(requests,[null,'metadata']);
});

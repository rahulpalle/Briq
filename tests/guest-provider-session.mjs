import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {test} from 'node:test';
import {createCalendarProviders} from '../server/integrations/calendar-providers.mjs';
import {providerBrowserSession} from '../deploy/provider-session.mjs';

test('guests can connect a private app across server instances with browser-scoped consent',async()=>{
  const records=new Map(),key=randomBytes(32);
  const store={read:async path=>records.get(path),write:async(path,value,{ifMatch})=>{
    assert.equal(records.get(path)?.etag,ifMatch);
    records.set(path,{value,etag:(ifMatch || 0)+1});
  }};
  const origin='https://workspace.example',env={SYNCHRONOUS_GOOGLE_CLIENT_ID:'test-client',SYNCHRONOUS_GOOGLE_CLIENT_SECRET:'test-secret'};
  let cookie='',challenge;
  const call=async(path,{otherBrowser=false,method='GET',user}={})=>{
    const headers={},res={setHeader:(k,v)=>{headers[k]=v;},writeHead(status,h){this.status=status;Object.assign(headers,h);},end(value){this.value=value;}};
    const upstream=async(url,options)=>{
      assert.equal(url,'https://oauth2.googleapis.com/token');
      assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),challenge);
      return Response.json({access_token:'private-provider-token',expires_in:3600});
    };
    const handle=createCalendarProviders({env,workspaceOrigin:origin,upstream,browserSession:providerBrowserSession(store,key)});
    await handle({method,url:path,workspaceAccount:user,headers:{origin,'x-workspace-calendar':'1',cookie:otherBrowser?'':cookie}},res,path.split('?')[0]);
    if(headers['Set-Cookie'])cookie=headers['Set-Cookie'].split(';')[0];
    return {status:res.status,location:headers.Location,data:res.value && JSON.parse(res.value)};
  };
  const start=await call('/api/accounts/gmail/connect');
  assert.equal(start.status,302);
  const oauth=new URL(start.location);
  challenge=oauth.searchParams.get('code_challenge');
  const cb='/api/accounts/gmail/callback?code=fixture&state='+oauth.searchParams.get('state');
  assert.equal((await call(cb,{otherBrowser:true})).status,401);
  assert.equal((await call(cb)).status,302);
  assert.equal((await call(cb)).status,400);
  assert.equal((await call('/api/accounts/gmail/status')).data.connected,true);
  assert.equal((await call('/api/accounts/gmail/status',{otherBrowser:true})).data.connected,false);
  assert.equal((await call('/api/accounts/gmail/status',{user:'named-member'})).data.connected,false);
  assert.ok(!JSON.stringify([...records.values()]).includes('private-provider-token'));
  assert.equal((await call('/api/accounts/gmail/disconnect',{method:'POST'})).status,200);
  assert.equal((await call('/api/accounts/gmail/status')).data.connected,false);
});

test('gmail keeps every connected Google account and lists that account’s mail',async()=>{
  const env={SYNCHRONOUS_GOOGLE_CLIENT_ID:'test-client',SYNCHRONOUS_GOOGLE_CLIENT_SECRET:'test-secret'};
  const origin='https://workspace.example';
  const tokens=[];
  const upstream=async(url,options)=>{
    const href=String(url);
    if(href==='https://oauth2.googleapis.com/token'){
      const token='token-'+(tokens.length+1);
      tokens.push(token);
      return Response.json({access_token:token,expires_in:3600});
    }
    if(href==='https://gmail.googleapis.com/gmail/v1/users/me/profile'){
      const token=options.headers.Authorization.split(' ')[1];
      return Response.json({emailAddress:token+'@example.com'});
    }
    if(href.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages')){
      const token=options.headers.Authorization.split(' ')[1];
      if(href.includes('/messages/')) return Response.json({id:token,threadId:'t',labelIds:['INBOX'],snippet:token,payload:{mimeType:'text/plain',headers:[{name:'Subject',value:token},{name:'From',value:token+'@example.com'}]}});
      return Response.json({messages:[{id:token}]});
    }
    throw Error(href);
  };
  const handle=createCalendarProviders({env,workspaceOrigin:origin,upstream});
  let cookie='';
  const call=async(path,{method='GET'}={})=>{
    const headers={},res={setHeader:(k,v)=>{headers[k]=v;},writeHead(status,h){this.status=status;Object.assign(headers,h);},end(value){this.value=value;}};
    await handle({method,url:path,headers:{origin,'x-workspace-calendar':'1',cookie}},res,path.split('?')[0]);
    if(headers['Set-Cookie'])cookie=headers['Set-Cookie'].split(';')[0];
    return {status:res.status,location:headers.Location,data:res.value && JSON.parse(res.value)};
  };
  async function connect(){
    const start=await call('/api/accounts/gmail/connect');
    assert.equal(start.status,302);
    const oauth=new URL(start.location);
    assert.equal((await call('/api/accounts/gmail/callback?code=fixture&state='+oauth.searchParams.get('state'))).status,302);
  }
  await connect();
  await connect();
  const status=await call('/api/accounts/gmail/status');
  assert.equal(status.data.connected,true);
  assert.equal(status.data.mailboxes.length,2);
  assert.deepEqual(status.data.mailboxes.map(box=>box.email).sort(),['token-1@example.com','token-2@example.com']);
  const listed=[];
  for(const box of status.data.mailboxes){
    const page=await call('/api/accounts/gmail/list?folder=inbox&connection='+box.connectionId);
    assert.equal(page.status,200);
    listed.push(page.data.items[0].subject);
  }
  assert.deepEqual(listed.sort(),['token-1','token-2']);
  const first=status.data.mailboxes[0];
  assert.equal((await call('/api/accounts/gmail/disconnect?connection='+first.connectionId,{method:'POST'})).status,200);
  const after=await call('/api/accounts/gmail/status');
  assert.equal(after.data.connected,true);
  assert.equal(after.data.mailboxes.length,1);
  assert.notEqual(after.data.mailboxes[0].connectionId,first.connectionId);
  assert.equal((await call('/api/accounts/gmail/list?folder=inbox&connection='+first.connectionId)).status,404);
});

test('a signed-in Briq account keeps the mailbox after the browser session ends',async()=>{
  const records=new Map(),key=randomBytes(32);
  const store={read:async path=>records.get(path),write:async(path,value,{ifMatch})=>{
    assert.equal(records.get(path)?.etag,ifMatch);
    records.set(path,{value,etag:(ifMatch || 0)+1});
  }};
  const origin='https://briq.sh',env={SYNCHRONOUS_GOOGLE_CLIENT_ID:'test-client',SYNCHRONOUS_GOOGLE_CLIENT_SECRET:'test-secret'};
  const upstream=async(url,options)=>{
    const href=String(url);
    if(href==='https://oauth2.googleapis.com/token'){
      const grant=options.body.get('grant_type');
      if(grant==='refresh_token'){
        assert.equal(options.body.get('refresh_token'),'stored-refresh');
        return Response.json({access_token:'refreshed-token',expires_in:3600});
      }
      return Response.json({access_token:'first-token',refresh_token:'stored-refresh',expires_in:1});
    }
    if(href==='https://gmail.googleapis.com/gmail/v1/users/me/profile')return Response.json({emailAddress:'owner@example.com'});
    throw Error(href);
  };
  const call=async(path,{method='GET',user='briq-user',cookie=''}={})=>{
    const headers={},res={setHeader(){},writeHead(status,h){this.status=status;Object.assign(headers,h||{});},end(value){this.value=value;}};
    const handle=createCalendarProviders({env,workspaceOrigin:origin,upstream,browserSession:providerBrowserSession(store,key)});
    await handle({method,url:path,workspaceAccount:user,headers:{origin,'x-workspace-calendar':'1',cookie}},res,path.split('?')[0]);
    return {status:res.status,location:headers.Location,data:res.value && JSON.parse(res.value)};
  };
  const start=await call('/api/accounts/gmail/connect');
  assert.equal(start.status,302);
  const oauth=new URL(start.location);
  assert.equal(oauth.searchParams.get('access_type'),'offline');
  assert.equal((await call('/api/accounts/gmail/callback?code=fixture&state='+oauth.searchParams.get('state'))).status,302);
  assert.equal((await call('/api/accounts/gmail/status',{cookie:''})).data.connected,true);
  assert.equal((await call('/api/accounts/gmail/status',{user:'someone-else'})).data.connected,false);
  assert.equal((await call('/api/accounts/gmail/status')).data.email,'owner@example.com');
  assert.ok(!JSON.stringify([...records.values()]).includes('stored-refresh'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {handleConnectedApp} from '../cloud-apps.mjs';

for (const provider of ['gmail', 'outlook']) {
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

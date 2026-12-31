import assert from 'node:assert/strict';
import test from 'node:test';
import {handleConnectedApp} from '../server/integrations/cloud-apps.mjs';

for (const kind of ['form','site','vid']) {
  test('Drive browses '+kind+' originals without offering import', async()=>{
    const mimeType='application/vnd.google-apps.'+kind;
    const file={id:'abc',name:'Example',mimeType,webViewLink:'https://drive.google.com/open?id=abc'};
    const request=(provider,action,query,upstream)=>handleConnectedApp(provider,action,{method:'GET'},null,
      new URL('https://example.test/?'+query),{token:'fixture'},upstream,(status,body)=>({status,body}));
    const {status,body}=await request('drive','list','kind='+kind+'&q=Example',async url=>{
      const q=new URL(url).searchParams.get('q');
      assert.ok(q.includes("mimeType = '"+mimeType+"'"));
      assert.ok(q.includes("name contains 'Example'"));
      return Response.json({files:[file]});
    });
    assert.equal(status,200);
    assert.equal(body.items[0].web,file.webViewLink);
    assert.equal(body.items[0].ext,null);
    await assert.rejects(request('drive','content','id=abc',async()=>Response.json(file)),{status:415});
    await assert.rejects(request('onedrive','list','kind='+kind,assert.fail),{status:400});
  });
}

for(const kind of ['whiteboard','loop','clipchamp']){
  test('OneDrive filters '+kind+' originals and keeps folders',async()=>{
    const value=[{id:'1',name:'Example.'+kind,webUrl:'https://example.test/original'},
      {id:'2',name:'Other.docx'},{id:'3',name:'Folder',folder:{}}];
    const result=await handleConnectedApp('onedrive','list',{method:'GET'},null,
      new URL('https://example.test/?kind='+kind),{token:'fixture'},async()=>Response.json({value}),(status,body)=>body);
    assert.deepEqual(result.items.map(i=>i.id),['1','3']);
    assert.equal(result.items[0].ext,null);
  });
}

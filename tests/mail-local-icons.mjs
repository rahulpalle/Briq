import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createWorkspaceHandler} from '../server.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=await mkdtemp(join(tmpdir(),'mail-icon-'));
const app=createServer(createWorkspaceHandler({collabDirectory:dir}));
await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
try{
  const base='http://127.0.0.1:'+app.address().port+'/api/collab?action=';
  const session=await fetch(new URL('/api/accounts/status',base));
  const cookie=session.headers.get('set-cookie').split(';')[0];
  assert.match(cookie,/^sync_cal=/);
  const options={headers:{cookie}};
  const icon=base+'mail-icon&workspace=default&domain=';
  assert.equal((await fetch(icon+'gmail.com')).status,401);
  assert.equal((await fetch(base+'mail-matches',options)).status,401);
  assert.deepEqual(await (await fetch(icon+'gmail.com',options)).json(),{icon:null});
  if(process.env.LIVE_MAIL_ICONS){
    for(const domain of ['coinbase.com','photonengine.com','splitwise.com','link.com','revolut.com','cvs.com','useorigin.com']){
      const response=await fetch(icon+domain,options);
      assert.equal(response.status,200);
      assert.match((await response.json()).icon,/^data:image\//,domain);
      console.log(domain,'passed');
    }
  }
}finally{
  app.closeAllConnections();
  app.close();
  await rm(dir,{recursive:true,force:true});
}

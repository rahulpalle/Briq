import {createHash,randomBytes} from 'node:crypto';
import {encryptGrant,decryptGrant} from '../beta/provider-grants.mjs';

// Guests get an eight-hour browser session. A signed-in Briq account keeps its grants on that account.
// Only an opaque guest token travels in a cookie. Grants stay in private storage.
export function providerBrowserSession(store,key){
  return async(req,res,create)=>{
    if(!key)return;
    const account=req.workspaceAccount || '';
    let token;
    if(!account){
      token=(req.headers.cookie || '').match(/(?:^|;\s*)__Host-synchronous-apps=([a-f0-9]{64})(?:;|$)/)?.[1];
      if(!token){
        if(!create)return;
        token=randomBytes(32).toString('hex');
        res.setHeader('Set-Cookie','__Host-synchronous-apps='+token+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800');
      }
    }
    const path=account
      ? 'provider-accounts/'+createHash('sha256').update('briq-provider-v1/'+account).digest('hex')
      : 'provider-sessions/'+createHash('sha256').update('guest/'+token).digest('hex');
    const record=await store.read(path);
    if(!record && !create && !account)return;
    const data=record?decryptGrant(key,path,Buffer.from(record.value,'base64')):{accounts:{},pending:{}};
    for(const account of Object.values(data.accounts)){
      if(account.pages)account.pages=new Map(account.pages);
    }
    const serialize=()=>JSON.stringify(data,(_key,value)=>value instanceof Map?[...value]:value);
    const original=serialize();
    return {...data,accountBound:Boolean(account),async persist(){
      const serialized=serialize();
      if(serialized===original)return;
      const value=encryptGrant(key,path,JSON.parse(serialized)).toString('base64');
      await store.write(path,value,{ifMatch:record?.etag,ttlDays:account?null:1});
    }};
  };
}

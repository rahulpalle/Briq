// Optional for one local server per data directory. Keep the same output
// snapshots as the hosted job store, never the prompt, source bundle or cookie.
// Use a separate encryption context from the local integration credentials.
import {createCipheriv,createDecipheriv,hkdfSync,randomBytes,randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';

const conflict=()=>Object.assign(Error('Job revision conflict'),{status:412});
export function localJobHistory(directory,loadKey){
  const instance=randomUUID();
  let secret;
  async function access(fn){
    const {DatabaseSync}=await import('node:sqlite');
    mkdirSync(directory,{recursive:true,mode:0o700});
    secret??=hkdfSync('sha256',loadKey(),Buffer.alloc(0),'briq/scout-local-history/v1',32);
    const db=new DatabaseSync(join(directory,'scout-history.sqlite'));
    try{
      db.exec('PRAGMA busy_timeout=1000');
      db.exec('CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, revision TEXT, expiry INTEGER, data BLOB)');
      db.exec('BEGIN IMMEDIATE');
      db.prepare('DELETE FROM jobs WHERE expiry<=?').run(Date.now());
      const output=fn(db);
      db.exec('COMMIT');
      return output;
    }finally{db.close();}
  }
  return {
    read(id){
      return access(db=>{
        const row=db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
        if(!row)return null;
        const data=Buffer.from(row.data);
        const decipher=createDecipheriv('aes-256-gcm',secret,data.subarray(0,12));
        decipher.setAAD(Buffer.from(JSON.stringify([id,row.revision,row.expiry])));
        decipher.setAuthTag(data.subarray(12,28));
        const {owner,value}=JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString());
        if(owner!==instance && value.state==='working'){
          // An interrupted worker cannot be safely replayed. Let the normal
          // resume flow check the assignment against the saved draft identity.
          Object.assign(value,{state:'failed',phase:'Interrupted',
            error:'The local server restarted during this task. Check the last result before continuing.'});
        }
        return {value,etag:row.revision};
      });
    },
    write(id,value,{ifMatch,ttlDays=7}={}){
      return access(db=>{
        const current=db.prepare('SELECT revision FROM jobs WHERE id=?').get(id);
        if(current?.revision!==ifMatch)throw conflict();
        if(!current && db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n>=500)
          throw Object.assign(Error('Local history full'),{status:503});
        const etag=randomUUID(),expiry=Date.now()+Math.min(7,ttlDays)*86400000;
        const nonce=randomBytes(12);
        const cipher=createCipheriv('aes-256-gcm',secret,nonce);
        cipher.setAAD(Buffer.from(JSON.stringify([id,etag,expiry])));
        const body=Buffer.concat([cipher.update(JSON.stringify({owner:instance,value})),cipher.final()]);
        const data=Buffer.concat([nonce,cipher.getAuthTag(),body]);
        db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?,?)').run(id,etag,expiry,data);
        return {value,etag};
      });
    }
  };
}

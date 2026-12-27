import {mkdir, readFile, writeFile, readdir, stat, unlink, rm, rename} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {randomBytes,createHash} from 'node:crypto';

function safe(path){
  const clean=String(path || '').replace(/^\/+/, '');
  if(!clean || clean.includes('..') || clean.includes('\\')) throw Object.assign(Error('Invalid storage path.'),{status:400});
  return clean;
}

export function createFsCollabStore(directory){
  const root=join(directory,'collab-v1');
  const file=path=>join(root,safe(path));
  async function ensure(path){await mkdir(dirname(file(path)),{recursive:true});}
  async function readJson(path){
    for(let attempt=0;attempt<3;attempt++){
      try{
        const text=await readFile(file(path),'utf8');
        if(!text){await new Promise(resolve=>setTimeout(resolve,15));continue;}
        return {value:JSON.parse(text),etag:createHash('sha256').update(text).digest('hex')};
      }catch(error){
        if(error.code==='ENOENT')return null;
        if(attempt<2 && error instanceof SyntaxError){await new Promise(resolve=>setTimeout(resolve,15));continue;}
        throw error;
      }
    }
    return null;
  }
  async function writeJson(path,value){
    await ensure(path);
    const target=file(path), temp=target+'.'+randomBytes(6).toString('hex')+'.tmp';
    await writeFile(temp,JSON.stringify(value));
    await rename(temp,target);
    return {pathname:path};
  }
  async function walk(prefix, acc=[]){
    let entries=[];
    try{entries=await readdir(file(prefix),{withFileTypes:true});}
    catch(error){if(error.code==='ENOENT')return acc;throw error;}
    for(const entry of entries){
      const next=(prefix?prefix.replace(/\/$/,'')+'/':'')+entry.name;
      if(entry.isDirectory())await walk(next,acc);
      else if(!entry.name.endsWith('.tmp'))acc.push(next);
    }
    return acc;
  }
  const writes=new Map();
  async function withWriteLock(path,run){
    const previous=writes.get(path) || Promise.resolve();
    let release;
    const current=new Promise(resolve=>{release=resolve;});
    const tail=previous.then(()=>current);
    writes.set(path,tail);
    await previous;
    try{return await run();}
    finally{release();if(writes.get(path)===tail)writes.delete(path);}
  }
  return {
    clientUpload:false,
    async read(path){return readJson(path);},
    async write(path,value,options){
      return withWriteLock(path,async()=>{
        if(options?.ifMatch){
          const current=await readJson(path);
          if(!current || String(current.etag)!==String(options.ifMatch))throw Object.assign(Error('conflict'),{status:412});
        }
        return writeJson(path,value);
      });
    },
    async insert(path,value){
      return withWriteLock(path,async()=>{
        const existing=await readJson(path);
        if(existing)return existing.value;
        await writeJson(path,value);
        return value;
      });
    },
    async meter(){},
    async list(prefix,{limit=1000,cursor}={}){
      const start=prefix.replace(/\/$/,'');
      const paths=(await walk(start)).filter(path=>path===start || path.startsWith(start.endsWith('/')?start:start+'/')).sort();
      const offset=cursor?Number(cursor)||0:0;
      const slice=paths.slice(offset,offset+limit);
      return {blobs:slice.map(pathname=>({pathname:'collab-v1/'+pathname})),hasMore:offset+limit<paths.length,cursor:offset+limit<paths.length?String(offset+limit):undefined};
    },
    async del(path){try{await unlink(file(path));}catch(error){if(error.code!=='ENOENT')throw error;}},
    async head(path){
      try{const info=await stat(file(path));return {size:info.size};}
      catch(error){if(error.code==='ENOENT')return null;throw error;}
    },
    async putBytes(path,bytes){
      await ensure(path);
      await writeFile(file(path),bytes);
    },
    async getBytes(path){
      try{
        const bytes=await readFile(file(path));
        return {stream:new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();}}),size:bytes.length};
      }catch(error){if(error.code==='ENOENT')return null;throw error;}
    },
    async setTtl(){},
    async removeTree(path){await rm(file(path),{recursive:true,force:true});}
  };
}

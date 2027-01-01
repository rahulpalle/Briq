import {createHash} from 'node:crypto';
import {mkdir,open,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import writeStoredZip from '../../src/utils/zip-store.js';

// These sizes control transfers and preview batches, never how many files are retained.
const pageBytes=256*1024, pageItems=32;
const entryPath=(folder,id)=>join(folder,createHash('sha256').update(id).digest('hex'));

// Keep only sizes and pending changes in RAM. Edits to the same output coalesce.
// A failed write stays pending and must be retried before publishing finished.json.
export function scoutStorage(folder){
  const sizes=new Map(),pending=new Map();
  let writing,ready=false;
  let chunks=0,earlier=[];
  async function drain(){
    if(!ready){await mkdir(folder,{recursive:true,mode:0o700});ready=true;}
    while(pending.size){
      const [id,snapshot]=pending.entries().next().value;
      const path=entryPath(folder,id);
      if(snapshot){
        await writeFile(path+'.tmp',snapshot,{mode:0o600});
        await rename(path+'.tmp',path);
      }else await rm(path,{force:true});
      if(pending.get(id)===snapshot)pending.delete(id);
    }
  }
  function start(){
    if(!writing)writing=drain().finally(()=>{writing=null;});
    return writing;
  }
  function update(id,snapshot){
    if(snapshot)sizes.set(id,Buffer.byteLength(snapshot));
    else sizes.delete(id);
    pending.set(id,snapshot);
    start().catch(()=>{}); // flush retries and propagates storage errors to the meeting.
  }
  // Keep participant discussion available for the recap beyond the room's
  // rolling 100-message window. Never serialize draft cards or account fields.
  function retainMessage({name,text,at,scout,scoutPrompt}){
    earlier.push({name,text,at,...(scout?{scout:true}:{}),...(scoutPrompt?{scoutPrompt:true}:{})});
    if(earlier.length===100){
      pending.set('chat/'+chunks++,JSON.stringify(earlier));
      earlier=[];
      start().catch(()=>{});
    }
  }
  async function history(){
    const messages=[];
    for(let i=0;i<chunks;i++){
      messages.push(...JSON.parse(await readFile(entryPath(folder,'chat/'+i),'utf8')));
    }
    return messages.concat(earlier);
  }
  async function flush(){
    if(writing)await writing.catch(()=>{});
    while(pending.size)await start();
  }
  async function* pages(){
    let rows=[],size=2;
    for(const [id,bytes] of sizes){
      if(rows.length&&(rows.length===2*pageItems-1||size+bytes+1>pageBytes)){
        yield Buffer.concat(rows);
        size=2;rows=[];
      }
      const body=await readFile(entryPath(folder,id));
      if(body.length!==bytes)throw Error('Incomplete Scout artifact.');
      if(rows.length)rows.push(comma);
      rows.push(body);
      size+=bytes+1;
    }
    if(rows.length)yield Buffer.concat(rows);
  }
  return {update,flush,pages,retainMessage,history,get count(){return sizes.size;},
    get inline(){
      return sizes.size<=pageItems&&Array.from(sizes.values()).reduce((bytes,n)=>bytes+n+1,1)<=pageBytes;
    },
    clear:()=>rm(folder,{recursive:true,force:true})};
}

const comma=Buffer.from(','), max32=0xffffffff;
async function writeAll(handle,bytes,position){
  for(let i=0;i<bytes.length;){
    const {bytesWritten}=await handle.write(bytes,i,bytes.length-i,position+i);
    if(!bytesWritten)throw Error('Could not write meeting archive.');
    i+=bytesWritten;
  }
}

// Preserve the original single JSON array in the downloadable ZIP. Each group
// also has a byte range so opening the Artifacts tab never needs the entire ZIP.
export async function writeMeetingMaterials(folder,path,contents,store){
  const count=store?.count||0;
  if(!count){
    await writeFile(path,writeStoredZip(contents,'application/zip',true),{mode:0o600});
    return {};
  }
  const pages=store.pages();
  const {value:first}=await pages.next();
  if(store.inline){
    const data=Buffer.concat([Buffer.from('['),first,Buffer.from(']')]);
    contents['scout-artifacts.json']=data;
    await writeFile(path,writeStoredZip(contents,'application/zip',true),{mode:0o600});
    return {scoutArtifacts:JSON.parse(data)};
  }
  const base=Buffer.from(writeStoredZip(contents,'application/zip',true));
  const trailer=base.subarray(-22);
  const offset=trailer.readUInt32LE(16);
  const directory=base.subarray(offset,-22);
  const handle=await open(path,'wx',0o600);
  try{
    const index=await open(join(folder,'scout.index'),'w',0o600);
    const name=Buffer.from('scout-artifacts.json');
    // Leave space for a ZIP64 extra field even if the final size is not known yet.
    const local=Buffer.alloc(30+name.length+20);
    const start=offset+local.length;
    let position=start,crc=0,total=0;
    async function append(buf){
      await writeAll(handle,buf,position);
      crc=writeStoredZip.crc32(buf,crc);
      position+=buf.length;
    }
    try{
      await writeAll(handle,base.subarray(0,offset),0);
      await append(Buffer.from('['));
      async function page(body){
        if(total)await append(comma);
        const range=Buffer.alloc(16);
        range.writeBigUInt64LE(BigInt(position));
        range.writeBigUInt64LE(BigInt(body.length),8);
        await append(body);
        await writeAll(index,range,total++*16);
      }
      await page(first);
      for await(const body of pages)await page(body);
      await append(Buffer.from(']'));
    }finally{await index.close();}
    const size=position-start,large=size>=max32;
    const extra=local.subarray(30+name.length);
    extra.writeUInt16LE(large?1:0xffff);
    extra.writeUInt16LE(16,2);
    extra.writeBigUInt64LE(BigInt(size),4);
    extra.writeBigUInt64LE(BigInt(size),12);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(large?45:20,4);
    local.writeUInt16LE(0x0800,6);
    local.writeUInt16LE(33,12);
    local.writeUInt32LE(crc,14);
    local.writeUInt32LE(Math.min(size,max32),18);
    local.writeUInt32LE(Math.min(size,max32),22);
    local.writeUInt16LE(name.length,26);
    local.writeUInt16LE(extra.length,28);
    name.copy(local,30);
    await writeAll(handle,local,offset);
    const entry=Buffer.alloc(46+name.length+extra.length);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(45,4);
    local.copy(entry,6,4,30);
    entry.writeUInt32LE(offset,42);
    local.copy(entry,46,30);
    const length=directory.length+entry.length;
    const members=trailer.readUInt16LE(10)+1;
    trailer.writeUInt16LE(members,8);
    trailer.writeUInt16LE(members,10);
    trailer.writeUInt32LE(length,12);
    trailer.writeUInt32LE(Math.min(position,max32),16);
    const end=[directory,entry];
    if(position>=max32){
      const zip64=Buffer.alloc(76);
      zip64.writeUInt32LE(0x06064b50);
      zip64.writeBigUInt64LE(44n,4);
      zip64.writeUInt16LE(45,12);
      zip64.writeUInt16LE(45,14);
      zip64.writeBigUInt64LE(BigInt(members),24);
      zip64.writeBigUInt64LE(BigInt(members),32);
      zip64.writeBigUInt64LE(BigInt(length),40);
      zip64.writeBigUInt64LE(BigInt(position),48);
      zip64.writeUInt32LE(0x07064b50,56);
      zip64.writeBigUInt64LE(BigInt(position+length),64);
      zip64.writeUInt32LE(1,72);
      end.push(zip64);
    }
    await writeAll(handle,Buffer.concat([...end,trailer]),position);
    return {scoutPages:total};
  }finally{await handle.close();}
}

async function readRange(path,start,length){
  const file=await open(path,'r');
  try{
    const buffer=Buffer.alloc(length);
    for(let i=0;i<length;){
      const {bytesRead}=await file.read(buffer,i,length-i,start+i);
      if(!bytesRead)throw Error('Incomplete meeting archive.');
      i+=bytesRead;
    }
    return buffer;
  }finally{await file.close();}
}

export async function scoutPage(folder,page){
  const range=await readRange(join(folder,'scout.index'),page*16,16);
  const body=await readRange(join(folder,'materials.zip'),Number(range.readBigUInt64LE()),Number(range.readBigUInt64LE(8)));
  return JSON.parse('['+body.toString()+']');
}

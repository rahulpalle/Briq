import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {link,mkdir,readdir,readFile,rename,rm,stat,truncate,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {scoutStorage,scoutPage,writeMeetingMaterials} from './scout-storage.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const digest=value=>createHash('sha256').update(value).digest('hex');
const readJson=async path=>JSON.parse(await readFile(path,'utf8'));
const textLog=entries=>(entries || []).map(entry=>
  '['+new Date(entry.at).toISOString()+'] '+entry.name+': '+entry.text).join('\n');
const recordingLimit=64*1024*1024;

// A room can outlive Scout and its rolling chat history. Store the most
// recent public version by output ID, independently of either lifecycle.
export function rememberScoutArtifact(room,item,id=item?.sourceId) {
  if(!room.archiveRun||!id||room.finishing)return;
  const snapshot=item?JSON.stringify(item):null;
  if(room.scoutStore)return room.scoutStore.update(id,snapshot);
  // Independent participant services can run without a filesystem archive.
  const items=room.scoutArtifacts??=new Map();
  if(item)items.set(id,snapshot);
  else items.delete(id);
}

export function createMeetingArchive(directory) {
  let uploads=0;
  const home=key=>join(directory,key);
  const runHome=(key,run)=>join(home(key),run);
  function begin(key,room){
    room.scoutStore=scoutStorage(join(runHome(key,room.archiveRun),'scout-work'));
  }
  async function reservation(key) {
    try{return await readJson(join(home(key),'owner.json'));}
    catch(error){if(error.code!=='ENOENT')throw error;return null;}
  }
  function owns(owner,secret,account) {
    return Boolean(owner && typeof secret==='string' && uuid.test(secret) &&
      owner.hash===digest(secret) && owner.account===(account || null));
  }
  async function reserve(key,secret,account) {
    if(typeof secret!=='string' || !uuid.test(secret))return false;
    await mkdir(home(key),{recursive:true,mode:0o700});
    const location=join(home(key),'owner.json');
    const temporary=join(home(key),randomUUID()+'.tmp');
    try{
      await writeFile(temporary,JSON.stringify({hash:digest(secret),account:account || null}),{mode:0o600,flag:'wx'});
      await link(temporary,location);
      return true;
    }catch(error){
      if(error.code!=='EEXIST')throw error;
      return owns(await reservation(key),secret,account);
    }finally{await rm(temporary,{force:true});}
  }
  // The attendance token scopes roster access to admitted participants.
  const attendancePath=(key,token)=>join(home(key),'attendance-'+digest(token)+'.json');
  async function attendance(key,token){
    try{return await readJson(attendancePath(key,token));}
    catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  const latestAttendancePath=key=>join(home(key),'latest-attendance.json');
  async function latestAttendance(key){
    try{return await readJson(latestAttendancePath(key));}
    catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  async function saveAttendance(key,token,stats,participants){
    const temporary=join(home(key),randomUUID()+'.tmp');
    try{
      await writeFile(temporary,JSON.stringify({...stats,participants}),{mode:0o600});
      await rename(temporary,attendancePath(key,token));
      await writeFile(temporary,JSON.stringify(stats),{mode:0o600});
      await rename(temporary,latestAttendancePath(key));
    }finally{await rm(temporary,{force:true});}
  }
  async function finalize(key,room) {
    if(!room.archiveRun)return false;
    const created=new Date().toISOString(), folder=runHome(key,room.archiveRun);
    // Retrying a failed attendance receipt must not overwrite published files.
    try{await stat(join(folder,'finished.json'));return true;}
    catch(error){if(error.code!=='ENOENT')throw error;}
    const stats={startedAt:room.startedAt,endedAt:room.endedAt,participantCount:room.attendees?.size};
    const contents={
      'meeting.json':JSON.stringify({version:1,room:key,created,...stats}),
      'notes.txt':room.notes?.text || '',
      'transcript.txt':textLog(room.transcript)
    };
    if(!room.scoutStore&&room.scoutArtifacts?.size){
      begin(key,room);
      for(const [id,value] of room.scoutArtifacts)room.scoutStore.update(id,value);
    }
    await room.scoutStore?.flush();
    const earlier=await room.scoutStore?.history()||[];
    const chat=earlier.concat(room.chat||[]);
    contents['chat.txt']=textLog(chat);
    const chatLines=chat.filter(e=>!e.scout&&!e.scoutPrompt).map(({at,name,text})=>({at,name,text}));
    const transcriptLines=room.transcript || [];
    const recordings=(room.savedRecordings || []).map((item,index)=>({
      ...item,
      startedAt:room.recordingWindows?.[index]?.startedAt || item.startedAt || null,
      endedAt:room.recordingWindows?.[index]?.endedAt || item.endedAt || null
    }));
    const files=[];
    for(const asset of room.assets?.values() || []){
      const name=asset.info.name.replace(/[<>:"/\\|?*]/g,'_');
      const path='assets/'+(files.length+1)+'-'+name;
      contents[path]=asset.bytes;
      files.push({name:asset.info.name,path,size:asset.bytes.length});
    }
    await mkdir(folder,{recursive:true,mode:0o700});
    if(room.recordingPart)await rm(join(folder,'recording-part.tmp'),{force:true});
    const temporary=join(folder,randomUUID()+'.tmp');
    try{
      const scout=await writeMeetingMaterials(folder,temporary,contents,room.scoutStore);
      const materialsSize=(await stat(temporary)).size;
      await rename(temporary,join(folder,'materials.zip'));
      await writeFile(join(folder,'summary.json'),JSON.stringify({...stats,...scout,participants:Array.from(room.attendees?.values() || []),notes:contents['notes.txt'],chat:contents['chat.txt'],chatCount:chat.length,chatLines,
        transcript:contents['transcript.txt'],transcriptLines,recordings,files,...(room.scoutSequence?{scoutEntries:room.transcript.filter(t=>t.scoutSession)}:{})}),{mode:0o600});
      await writeFile(temporary,JSON.stringify({id:room.archiveRun,created,recordings,...stats,materialsSize,...(room.scoutStore?.count?{scoutCount:room.scoutStore.count,scoutPages:scout.scoutPages}:{}),hasDiscussion:Boolean(transcriptLines.length || contents['notes.txt'].trim() || contents['chat.txt'].trim())}),{mode:0o600});
      await rename(temporary,join(folder,'finished.json'));
      // A cleanup failure must not invalidate a successfully published archive.
      if(room.scoutStore)await room.scoutStore.clear().catch(()=>{});
    }finally{await rm(temporary,{force:true});}
    return true;
  }
  async function recording(req,key,room,recordingId) {
    if(!room.archiveRun || !uuid.test(recordingId || ''))return {status:400,error:'A saved meeting room is required.'};
    const type=req.headers['content-type'];
    const extension=type==='video/webm'?'webm':type==='video/mp4'?'mp4':'';
    if(!extension)return {status:415,error:'Choose a WebM or MP4 recording.'};
    const existing=room.savedRecordings?.find(item=>item.id===recordingId);
    if(existing)return {status:200,recording:existing};
    const declared=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(declared) || declared<1 || declared>recordingLimit)return {status:413,error:'Recordings must be 64 MB or smaller.'};
    const range=req.headers['content-range'];
    const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(range || '');
    const [offset,end,total]=match ? [Number(match[1]),Number(match[2])+1,Number(match[3])] : [0,declared,declared];
    if(total>recordingLimit)return {status:413,error:'Recordings must be 64 MB or smaller.'};
    if((range && !match) || end>total || end-offset!==declared){
      return {status:400,error:'Invalid recording upload range.'};
    }
    if(uploads>=2 || room.recordingUpload)return {status:429,error:'Another recording is being saved. Try again.'};
    const saved=room.savedRecordings ||= [];
    if(saved.length>=8 || saved.reduce((sum,item)=>sum+item.size,0)+total>recordingLimit){
      return {status:413,error:'This call has reached its recording storage limit. Download the recording separately.'};
    }
    uploads++;
    const work=(async()=>{
      let part=room.recordingPart;
      if(range && offset && (part?.id!==recordingId || part.total!==total || part.extension!==extension || offset>part.offset)){
        req.resume();
        return {status:409,error:'The recording upload is missing a part.'};
      }
      if(range && part?.id===recordingId && part.offset>offset){
        req.resume();
        return end<=part.offset && part.total===total && part.extension===extension
          ? {status:200,nextOffset:end}
          : {status:409,error:'The recording upload range overlaps another part.'};
      }
      const chunks=[];
      let size=0;
      for await(const chunk of req.iterator({destroyOnReturn:false})){
        size+=chunk.length;
        if(size>declared){req.resume();return {status:413,error:'The recording exceeded its declared size.'};}
        chunks.push(chunk);
      }
      if(size!==declared)return {status:400,error:'The recording upload was interrupted.'};
      const folder=runHome(key,room.archiveRun);
      await mkdir(folder,{recursive:true,mode:0o700});
      const file='recording-'+recordingId+'.'+extension;
      const bytes=Buffer.concat(chunks,size);
      if(range){
        const temporary=join(folder,'recording-part.tmp');
        if(!offset){
          part=room.recordingPart={id:recordingId,total,extension,offset:0};
          await writeFile(temporary,bytes,{mode:0o600});
        }else{
          try{await writeFile(temporary,bytes,{flag:'a'});}
          catch(error){await truncate(temporary,offset);throw error;}
        }
        if(end<total){
          part.offset=end;
          return {status:202,nextOffset:end};
        }
        try{await rename(temporary,join(folder,file));}
        catch(error){await truncate(temporary,offset);throw error;}
        room.recordingPart=null;
      }else await writeFile(join(folder,file),bytes,{mode:0o600});
      const window=room.recordingWindows?.[saved.length] || {};
      const item={id:recordingId,file,size:total,extension,startedAt:window.startedAt || room.recordingStartedAt || null,endedAt:window.endedAt || null};
      const picture=/^(\d{1,4}),(\d{1,4})(,trim(,audio)?(?:,y,(\d{1,4}),(\d{1,4}))?(?:,grid,([23]))?)?$/.exec(req.headers['x-recording-picture'] || '');
      if(picture){
        const left=Number(picture[1]),right=Number(picture[2]);
        if(left<right && right<=1000){
          item.picture={left,right};
          if(picture[3])item.picture.trimSafe=true;
          if(picture[4])item.picture.audioOnly=true;
          if(picture[7] && !picture[4])item.picture.grid=Number(picture[7]);
          const top=Number(picture[5]),bottom=Number(picture[6]);
          if(top<bottom && bottom<=1000){
            item.picture.top=top;
            item.picture.bottom=bottom;
          }
        }
      }
      saved.push(item);
      return {status:201,recording:item};
    })();
    room.recordingUpload=work;
    try{return await work;}
    finally{room.recordingUpload=null;uploads--;}
  }
  async function list(key) {
    const names=await readdir(home(key));
    const sessions=await Promise.all(names.filter(name=>uuid.test(name)).map(async name=>{
      try{return await readJson(join(runHome(key,name),'finished.json'));}
      catch(error){if(error.code!=='ENOENT')throw error;return null;}
    }));
    return sessions.filter(Boolean).sort((a,b)=>b.created.localeCompare(a.created));
  }
  async function download(res,key,run,file) {
    if(!uuid.test(run || '') || !/^(materials\.zip|recording-[a-f0-9-]{36}\.(webm|mp4))$/i.test(file))return false;
    const folder=runHome(key,run);
    let details,info;
    try{
      details=await readJson(join(folder,'finished.json'));
      if(file!=='materials.zip' && !details.recordings.some(item=>item.file===file))return false;
      info=await stat(join(folder,file));
    }catch(error){if(error.code==='ENOENT')return false;throw error;}
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment',
      'Content-Length':info.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    const stream=createReadStream(join(folder,file));
    res.once('close',()=>stream.destroy());
    stream.on('error',()=>res.destroy());
    stream.pipe(res);
    return true;
  }
  async function summary(key,run) {
    if(!uuid.test(run || ''))return null;
    const folder=runHome(key,run);
    try{await stat(join(folder,'finished.json'));return await readJson(join(folder,'summary.json'));}
    catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  async function artifacts(key,run,page){
    if(!uuid.test(run||'')||!Number.isSafeInteger(page)||page<0)return null;
    const folder=runHome(key,run);
    try{
      const details=await readJson(join(folder,'finished.json'));
      if(!(page<details.scoutPages))return null;
      return await scoutPage(folder,page);
    }catch(error){if(error.code==='ENOENT')return null;throw error;}
  }
  return {begin,reservation,owns,reserve,attendance,latestAttendance,saveAttendance,finalize,recording,list,download,summary,artifacts};
}

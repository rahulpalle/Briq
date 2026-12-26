const liveKinds=new Set(['note-text','note-item','note-meta','note-sketch','sheet-cell','doc-text','shape']);
const presenceColors=['#5b8def','#e07a5f','#81b29a','#c08457','#9b6bdf','#2a9d8f','#d62828','#457b9d','#db4d81','#879d29'];
const colorPattern=/^#[0-9a-f]{6}$/i;
const presenceTtl=8000, maxOps=400, maxOpBytes=16000, maxPresenceBytes=4000;

function requireValue(ok,status,message){if(!ok)throw Object.assign(Error(message),{status});}
function emptyRoom(){return {seq:0,checkpointSeq:0,contentVersion:0,ops:[],presence:{}};}
function livePath(fileId){return 'file-live/'+fileId;}

function checkedPresence(value,user,name,role){
  const presence=value && typeof value==='object' && !Array.isArray(value)?value:{};
  requireValue(Buffer.byteLength(JSON.stringify(presence))<=maxPresenceBytes,413,'Presence update is too large.');
  const view=presence.view && typeof presence.view==='object' && !Array.isArray(presence.view)?presence.view:{};
  const caret=view.caret;
  const pointer=presence.pointer && typeof presence.pointer==='object'?presence.pointer:null;
  return {
    user,name:String(name || user).slice(0,80),role,
    color:typeof presence.color==='string' && colorPattern.test(presence.color)?presence.color.toLowerCase():'',
    typing:Boolean(presence.typing),
    view:{
      kind:typeof view.kind==='string'?view.kind.slice(0,24):'',
      start:Number.isFinite(view.start)?view.start:undefined,
      end:Number.isFinite(view.end)?view.end:undefined,
      sheet:typeof view.sheet==='string'?view.sheet.slice(0,100):undefined,
      range:typeof view.range==='string'?view.range.slice(0,40):undefined,
      page:Number.isInteger(view.page)?view.page:undefined,
      shape:Number.isInteger(view.shape)?view.shape:undefined,
      caret:view.kind==='doc' && caret && [caret.x,caret.y,caret.points,caret.layout].every(Number.isFinite)?
        {x:caret.x,y:caret.y,points:Math.max(5,Math.min(96,caret.points)),layout:caret.layout}:undefined
    },
    pointer:pointer?.action==='click' && Number.isFinite(pointer.x) && Number.isFinite(pointer.y)?
      {action:'click',x:Math.max(0,Math.min(1,pointer.x)),y:Math.max(0,Math.min(1,pointer.y)),surface:String(pointer.surface || '').slice(0,24)}:null,
    at:Date.now()
  };
}

function checkedOp(op,user){
  requireValue(op && typeof op==='object' && !Array.isArray(op),400,'Invalid live edit.');
  requireValue(typeof op.id==='string' && op.id.length>=8 && op.id.length<=80,400,'Invalid live edit.');
  requireValue(liveKinds.has(op.kind),400,'Unsupported live edit.');
  const payload=op.payload && typeof op.payload==='object' && !Array.isArray(op.payload)?op.payload:{};
  requireValue(Buffer.byteLength(JSON.stringify(payload))<=maxOpBytes,413,'Live edit is too large.');
  return {id:op.id,user,kind:op.kind,payload,at:Date.now()};
}

function assignPresenceColors(people){
  const used=new Set(),unassigned=[];
  for(const person of people){
    const color=colorPattern.test(person.color)?person.color.toLowerCase():'';
    if(!color || used.has(color))unassigned.push(person);
    else{person.color=color;used.add(color);}
  }
  let next=0;
  for(const person of unassigned){
    let color=presenceColors.find(candidate=>!used.has(candidate));
    // Walk the full RGB space without repeating once the palette is in use.
    while(!color){
      const candidate='#'+((++next*0x9e3779)&0xffffff).toString(16).padStart(6,'0');
      if(!used.has(candidate))color=candidate;
    }
    person.color=color;used.add(color);
  }
}

function presentPeople(room){
  const cutoff=Date.now()-presenceTtl;
  const people=Object.values(room.presence || {}).filter(person=>person?.user && person.at>=cutoff)
    .map(({user:id,name,role,color,typing,view,pointer,at})=>({user:id,name,role,color,typing,view,pointer,at}));
  assignPresenceColors(people);
  return people.sort((a,b)=>a.name.localeCompare(b.name));
}

function presentRoom(room,user,since=0){
  const from=Number.isFinite(since)?Math.max(0,since):0;
  const reset=from>0 && room.ops.length && room.ops[0].seq>from+1;
  return {
    seq:room.seq,checkpointSeq:room.checkpointSeq,contentVersion:room.contentVersion,
    reset:Boolean(reset || from>room.seq),
    ops:(reset?room.ops:room.ops.filter(op=>op.seq>from)).map(({seq,id,user:author,kind,payload,at})=>({seq,id,user:author,kind,payload,at})),
    people:presentPeople(room),role:undefined,user
  };
}

async function readRoom(store,fileId){
  const entry=await store.read(livePath(fileId));
  return {entry,room:entry?.value?structuredClone(entry.value):emptyRoom()};
}

async function writeRoom(store,fileId,room,entry){
  if(entry)await store.write(livePath(fileId),room,{ifMatch:entry.etag});
  else if(store.insert)await store.insert(livePath(fileId),room);
  else await store.write(livePath(fileId),room);
}

export async function sharedFileLive(store,fileId,user,role,name,data,since=0){
  requireValue(role,404,'Shared file unavailable for this account.');
  const incomingOps=Array.isArray(data?.ops)?data.ops:[];
  requireValue(incomingOps.length<=40,413,'Too many live edits.');
  if(incomingOps.length)requireValue(role==='owner' || role==='editor',403,'Your role does not allow this change.');
  const ops=incomingOps.map(op=>checkedOp(op,user));
  const presence=data?.presence?checkedPresence(data.presence,user,name,role):null;
  const checkpoint=data?.checkpoint && typeof data.checkpoint==='object'?data.checkpoint:null;
  if(checkpoint)requireValue(role==='owner' || role==='editor',403,'Your role does not allow this change.');

  for(let attempt=0;attempt<8;attempt++){
    const {entry,room}=await readRoom(store,fileId);
    const cutoff=Date.now()-presenceTtl*3;
    for(const [id,person] of Object.entries(room.presence || {}))if(!person?.at || person.at<cutoff)delete room.presence[id];
    if(presence){
      const previous=room.presence?.[user];
      if(!previous || previous.at<=presence.at){
        room.presence={...room.presence,[user]:{...presence,color:previous?.color || presence.color}};
        assignPresenceColors(Object.values(room.presence).filter(person=>person?.user));
      }
    }
    const seen=new Set(room.ops.map(op=>op.id));
    for(const op of ops){
      if(seen.has(op.id))continue;
      room.seq+=1;
      room.ops.push({...op,seq:room.seq});
      seen.add(op.id);
    }
    if(checkpoint){
      const nextSeq=Number(checkpoint.seq);
      const version=Number(checkpoint.contentVersion);
      if(Number.isInteger(nextSeq) && nextSeq>=room.checkpointSeq)room.checkpointSeq=nextSeq;
      if(Number.isInteger(version) && version>=room.contentVersion)room.contentVersion=version;
    }
    if(room.ops.length>maxOps){
      const keepFrom=Math.max(room.checkpointSeq,room.ops.at(-maxOps)?.seq-1 || 0);
      room.ops=room.ops.filter(op=>op.seq>keepFrom);
    }
    try{
      await writeRoom(store,fileId,room,entry);
      const saved=await readRoom(store,fileId);
      const opsSaved=ops.every(op=>saved.room.ops.some(item=>item.id===op.id) || saved.room.checkpointSeq>=room.seq);
      const presenceSaved=!presence || saved.room.presence?.[user]?.at>=presence.at;
      if(opsSaved && presenceSaved)return presentRoom(saved.room,user,since);
    }catch(error){
      if(!(error.status===412 || error.name==='BlobPreconditionFailedError' || error.statusCode===412) && attempt===7)throw error;
    }
    await new Promise(resolve=>setTimeout(resolve,15+Math.floor(Math.random()*35)));
  }
  throw Object.assign(Error('The live session could not be updated. Retry.'),{status:503});
}

export async function readSharedFileLive(store,fileId,user,since=0){
  const {room}=await readRoom(store,fileId);
  return presentRoom(room,user,since);
}

export async function readSharedFilePeople(store,fileId){
  const {room}=await readRoom(store,fileId);
  return presentPeople(room);
}

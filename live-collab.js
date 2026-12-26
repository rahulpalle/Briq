const livePalette=['#5b8def','#e07a5f','#81b29a','#c08457','#9b6bdf','#2a9d8f','#d62828','#457b9d'];
function liveColor(user){
  let hash=0;
  for(const char of String(user || ''))hash=(hash*31+char.charCodeAt(0))>>>0;
  return livePalette[hash%livePalette.length];
}
function liveId(){return crypto.randomUUID();}

function createTextCrdt(seed=''){
  const nodes=[{id:'start',ch:'',parent:null,deleted:false}];
  const byId=new Map([['start',nodes[0]]]);
  function insertAfter(parent,id,ch){
    if(byId.has(id))return;
    const origin=parent || 'start';
    const node={id,ch,parent:origin,deleted:false};
    let index=nodes.findIndex(item=>item.id===origin);
    if(index<0)index=0;
    index++;
    while(index<nodes.length){
      const current=nodes[index];
      if(current.parent===origin){
        if(current.id<id){
          const sibling=current.id;
          index++;
          while(index<nodes.length){
            let walk=nodes[index],nested=false;
            while(walk && walk.id!=='start'){
              if(walk.id===sibling){nested=true;break;}
              walk=byId.get(walk.parent);
            }
            if(!nested)break;
            index++;
          }
          continue;
        }
        break;
      }
      let walk=current,under=false;
      while(walk && walk.id!=='start'){
        if(walk.parent===origin){under=true;break;}
        walk=byId.get(walk.parent);
      }
      if(!under)break;
      index++;
    }
    nodes.splice(index,0,node);
    byId.set(id,node);
  }
  function visible(){return nodes.filter(node=>!node.deleted && node.id!=='start');}
  function render(){return visible().map(node=>node.ch).join('');}
  function idAt(index){return visible()[index-1]?.id || 'start';}
  function indexOf(id){
    if(!id || id==='start')return 0;
    const items=visible();
    const at=items.findIndex(node=>node.id===id);
    return at<0?items.length:at+1;
  }
  function seedText(text){
    let parent='start';
    [...String(text || '')].forEach((ch,index)=>{
      const id='seed-'+index;
      insertAfter(parent,id,ch);
      parent=id;
    });
  }
  function apply(op){
    if(op.kind!=='note-text' && op.kind!=='doc-text')return;
    const payload=op.payload || {};
    if(payload.op==='insert'){
      const chars=[...String(payload.text || '')];
      let parent=payload.after || 'start';
      chars.forEach((ch,index)=>{
        const id=payload.ids?.[index] || op.id+'-'+index;
        insertAfter(parent,id,ch);
        parent=id;
      });
    }else if(payload.op==='delete'){
      for(const id of payload.ids || []){
        const node=byId.get(id);
        if(node)node.deleted=true;
      }
    }
  }
  seedText(seed);
  return {render,apply,idAt,indexOf,visible};
}

function textDiffOps(crdt,next,user){
  const prev=crdt.render();
  if(prev===next)return [];
  let start=0;
  while(start<prev.length && start<next.length && prev[start]===next[start])start++;
  let prevEnd=prev.length,nextEnd=next.length;
  while(prevEnd>start && nextEnd>start && prev[prevEnd-1]===next[nextEnd-1]){prevEnd--;nextEnd--;}
  const ops=[];
  if(prevEnd>start){
    ops.push({id:liveId(),kind:crdt.kind || 'note-text',payload:{op:'delete',ids:crdt.visible().slice(start,prevEnd).map(node=>node.id)}});
  }
  if(nextEnd>start){
    const text=next.slice(start,nextEnd),ids=[...text].map(()=>user+'-'+liveId());
    ops.push({id:liveId(),kind:crdt.kind || 'note-text',payload:{op:'insert',after:crdt.idAt(start),text,ids}});
  }
  for(const op of ops)crdt.apply(op);
  return ops;
}

function noteSurface(){
  return document.querySelector('.note-writing-area');
}
function officeFrame(){
  return document.querySelector('.office-frame');
}

function reseedNoteLive(session,text){
  const input=noteSurface();
  const next=String(text ?? input?.value ?? '');
  session.noteCrdt=createTextCrdt(next);
  session.noteCrdt.kind='note-text';
  session.noteText=next;
}

function bindNoteLive(session){
  const input=noteSurface();
  if(!input || session.noteBound===input)return;
  session.noteBound=input;
  session.noteCrdt=createTextCrdt(input.value);
  session.noteCrdt.kind='note-text';
  session.noteText=input.value;
  const publish=()=>{
    if(session.applying || session.role==='viewer')return;
    const ops=textDiffOps(session.noteCrdt,input.value,session.user);
    session.noteText=input.value;
    if(ops.length)session.queueOps(ops);
    session.presence.typing=true;
    session.presence.view={kind:'note',start:input.selectionStart,end:input.selectionEnd};
    clearTimeout(session.typingTimer);
    session.typingTimer=setTimeout(()=>{session.presence.typing=false;},4000);
  };
  input.addEventListener('input',publish);
  input.addEventListener('keyup',()=>{
    session.presence.view={kind:'note',start:input.selectionStart,end:input.selectionEnd};
  });
  input.addEventListener('pointermove',event=>{
    const box=input.getBoundingClientRect();
    session.presence.pointer={surface:'note',x:(event.clientX-box.left)/Math.max(1,box.width),y:(event.clientY-box.top)/Math.max(1,box.height)};
  });
  const form=input.closest('form');
  form?.addEventListener('input',()=>{
    if(session.applying || session.role==='viewer')return;
    const file=typeof activeEditor?.readFile==='function'?activeEditor.readFile():null;
    if(!file || file.type!=='Note')return;
    const meta={labels:file.note?.labels || [],color:file.note?.color,hideCompleted:file.note?.hideCompleted,items:file.note?.items || []};
    const sketch=file.note?.sketch || [];
    if(JSON.stringify(meta)!==session.noteMeta){
      session.noteMeta=JSON.stringify(meta);
      session.queueOps([{id:liveId(),kind:'note-meta',payload:meta}]);
    }
    if(JSON.stringify(sketch)!==session.noteSketch){
      session.noteSketch=JSON.stringify(sketch);
      session.queueOps([{id:liveId(),kind:'note-sketch',payload:{sketch}}]);
    }
  });
}

function applyNoteRemote(session,op){
  const input=noteSurface();
  if(op.kind==='note-text' && input && session.noteCrdt){
    const startId=session.noteCrdt.visible()[input.selectionStart-1]?.id;
    const endId=session.noteCrdt.visible()[input.selectionEnd-1]?.id;
    session.noteCrdt.apply(op);
    const next=session.noteCrdt.render();
    if(input.value!==next){
      session.applying=true;
      const start=startId?session.noteCrdt.indexOf(startId):input.selectionStart;
      const end=endId?session.noteCrdt.indexOf(endId):start;
      const current=files.find(item=>item.id===session.fileId);
      if(current){
        const updated={...current,content:next,updated:Date.now()};
        save(files.map(item=>item.id===updated.id?updated:item),{background:true,sharedRefresh:true});
        activeEditor?.acceptAssistantFile?.(updated);
      }
      input.value=next;
      input.setSelectionRange(Math.min(start,next.length),Math.min(end,next.length));
      session.noteText=next;
      session.applying=false;
    }
  }
  if(op.kind==='note-meta' || op.kind==='note-item'){
    const file=files.find(item=>item.id===session.fileId);
    if(!file)return;
    session.applying=true;
    file.note={...file.note,...op.payload};
    session.noteMeta=JSON.stringify({labels:file.note.labels || [],color:file.note.color,hideCompleted:file.note.hideCompleted,items:file.note.items || []});
    if(typeof activeEditor?.acceptAssistantFile==='function')activeEditor.acceptAssistantFile({...file});
    session.applying=false;
  }
  if(op.kind==='note-sketch'){
    const file=files.find(item=>item.id===session.fileId);
    if(!file)return;
    session.applying=true;
    file.note={...file.note,sketch:op.payload.sketch || []};
    session.noteSketch=JSON.stringify(file.note.sketch);
    const sketch=document.querySelector('.note-sketch');
    if(sketch){
      sketch.open=Boolean(file.note.sketch.length);
      const host=sketch;
      const read=typeof drawingEditor==='function'?null:null;
      void read;
      const svg=host.querySelector('svg');
      if(svg && typeof drawingSvg==='function')svg.replaceWith(drawingSvg(file.note.sketch));
    }
    session.applying=false;
  }
}

function officeRequest(kind,payload={}){
  const frame=officeFrame();
  const editor=activeEditor;
  if(!frame || !editor?.liveOffice)return Promise.resolve(null);
  return editor.liveOffice(kind,payload);
}

function bindOfficeLive(session){
  const frame=officeFrame();
  if(!frame || session.officeBound===frame)return;
  session.officeBound=frame;
  if(!session.officeListen){
    session.officeListen=true;
    window.addEventListener('synchronous-live-office',event=>{
      if(session.closed)return;
      if(event.detail?.kind==='live-view' && event.detail.view)session.presence.view=event.detail.view;
      if(event.detail?.kind==='live-pointer')session.presence.pointer={surface:'office',x:event.detail.x,y:event.detail.y};
      session.presence.typing=Boolean(event.detail?.typing);
    });
  }
}

function seedOfficeSnapshot(session,snapshot){
  if(!snapshot || session.officeReady)return;
  if(snapshot.module==='scalc')session.officeCells=Object.fromEntries((snapshot.cells || []).map(cell=>[cell.sheet+'!'+cell.address,cell.value]));
  else if(snapshot.module==='swriter'){session.docCrdt=createTextCrdt(snapshot.text || '');session.docCrdt.kind='doc-text';session.docText=snapshot.text || '';}
  else if(snapshot.shapes)session.officeShapes=snapshot.shapes;
  session.officeReady=true;
}
async function captureOfficeOps(session){
  if(session.role==='viewer' || session.applying)return;
  const snapshot=await officeRequest('live-snapshot');
  if(!snapshot)return;
  session.presence.view=snapshot.view || session.presence.view;
  session.presence.typing=Boolean(snapshot.typing);
  if(!session.officeReady){seedOfficeSnapshot(session,snapshot);return;}
  const ops=[];
  if(snapshot.module==='scalc'){
    const next={};
    for(const cell of snapshot.cells || [])next[cell.sheet+'!'+cell.address]=cell.value;
    if(!session.officeReady){session.officeCells=next;session.officeReady=true;return;}
    const previous=session.officeCells || {};
    const ops=[];
    for(const cell of snapshot.cells || []){
      const key=cell.sheet+'!'+cell.address;
      if(previous[key]!==cell.value)ops.push({id:liveId(),kind:'sheet-cell',payload:cell});
    }
    for(const key of Object.keys(previous)){
      if(!(key in next)){
        const split=key.indexOf('!');
        ops.push({id:liveId(),kind:'sheet-cell',payload:{sheet:key.slice(0,split),address:key.slice(split+1),value:''}});
      }
    }
    session.officeCells=next;
    if(ops.length)session.queueOps(ops);
    return;
  }
  if(snapshot.module==='swriter'){
    if(!session.docCrdt){session.docCrdt=createTextCrdt(snapshot.text || '');session.docCrdt.kind='doc-text';session.docText=snapshot.text || '';session.officeReady=true;return;}
    if((snapshot.text || '')!==session.docCrdt.render())ops.push(...textDiffOps(session.docCrdt,snapshot.text || '',session.user));
    session.docText=snapshot.text || '';
  }else if(snapshot.shapes){
    if(!session.officeReady){session.officeShapes=snapshot.shapes;session.officeReady=true;return;}
    const previous=session.officeShapes || [];
    snapshot.shapes.forEach((shape,index)=>{
      const before=previous[index];
      if(!before || before.text!==shape.text || before.x!==shape.x || before.y!==shape.y)
        ops.push({id:liveId(),kind:'shape',payload:shape});
    });
    session.officeShapes=snapshot.shapes;
  }
  if(ops.length)session.queueOps(ops);
}

async function applyOfficeRemote(session,ops){
  if(!ops.length)return;
  session.applying=true;
  try{
    if(ops.some(op=>op.kind==='doc-text') && !session.docCrdt){
      const current=await officeRequest('live-snapshot');
      if(current)seedOfficeSnapshot(session,current);
    }
    const translated=[];
    for(const op of ops){
      if(op.kind!=='doc-text'){translated.push(op);continue;}
      if(!session.docCrdt){session.docCrdt=createTextCrdt('');session.docCrdt.kind='doc-text';}
      const payload=op.payload || {};
      if(payload.op==='insert'){
        translated.push({...op,payload:{...payload,index:session.docCrdt.indexOf(payload.after || 'start')}});
        session.docCrdt.apply(op);
      }else if(payload.op==='delete'){
        const indexes=(payload.ids || []).map(id=>session.docCrdt.indexOf(id)-1).filter(index=>index>=0).sort((a,b)=>b-a);
        for(const index of indexes)translated.push({...op,id:op.id+'-'+index,payload:{op:'delete',index,length:1}});
        session.docCrdt.apply(op);
      }
    }
    const applied=await officeRequest('live-apply',{ops:translated});
    if(!applied)throw Error('The live edit could not be applied.');
    const snapshot=await officeRequest('live-snapshot');
    if(snapshot?.module==='scalc'){
      session.officeCells=Object.fromEntries((snapshot.cells || []).map(cell=>[cell.sheet+'!'+cell.address,cell.value]));
    }else if(snapshot?.module==='swriter'){
      if(!session.docCrdt){session.docCrdt=createTextCrdt(snapshot.text || '');session.docCrdt.kind='doc-text';}
      session.docText=snapshot.text || '';
    }else if(snapshot?.shapes)session.officeShapes=snapshot.shapes;
  }finally{session.applying=false;}
}

function renderLivePeople(session){
  const line=document.querySelector('.shared-people');
  if(!line)return;
  const others=(session.people || []).filter(person=>person.user!==session.user);
  line.hidden=!others.length;
  line.replaceChildren();
  for(const person of others){
    const chip=document.createElement('span');
    chip.className='shared-person';
    chip.style.setProperty('--live-color',person.color || liveColor(person.user));
    const mark=person.typing?' typing':person.view?.range?' · '+person.view.range:person.view?.kind==='note'?' editing':'';
    chip.textContent=person.name+mark;
    chip.title=person.typing?person.name+' is typing':person.name;
    line.append(chip);
  }
  renderLiveOverlays(session,others);
}

function renderLiveOverlays(session,people){
  document.querySelectorAll('.live-caret,.live-pointer,.live-selection').forEach(node=>node.remove());
  const note=noteSurface();
  if(note){
    for(const person of people){
      if(person.view?.kind==='note' && Number.isFinite(person.view.start)){
        const caret=document.createElement('span');
        caret.className='live-caret';
        caret.style.setProperty('--live-color',person.color || liveColor(person.user));
        caret.dataset.name=person.name;
        caret.style.left=Math.min(note.clientWidth-8,8+(person.view.start%80)*7)+'px';
        caret.style.top=8+Math.floor(person.view.start/80)*18+'px';
        note.parentElement?.append(caret);
      }
      if(person.pointer?.surface==='note'){
        const pointer=document.createElement('span');
        pointer.className='live-pointer';
        pointer.style.setProperty('--live-color',person.color || liveColor(person.user));
        pointer.style.left=(person.pointer.x*note.clientWidth)+'px';
        pointer.style.top=(person.pointer.y*note.clientHeight)+'px';
        pointer.dataset.name=person.name;
        note.parentElement?.append(pointer);
      }
    }
  }
  const frame=officeFrame();
  if(frame){
    const host=frame.parentElement || frame;
    host.style.position=host.style.position || 'relative';
    for(const person of people){
      if(person.view?.range){
        const badge=document.createElement('span');
        badge.className='live-selection';
        badge.style.setProperty('--live-color',person.color || liveColor(person.user));
        badge.textContent=person.name+' · '+person.view.range;
        host.append(badge);
      }
      if(person.pointer?.surface==='office'){
        const pointer=document.createElement('span');
        pointer.className='live-pointer';
        pointer.style.setProperty('--live-color',person.color || liveColor(person.user));
        pointer.style.left=(person.pointer.x*frame.clientWidth)+'px';
        pointer.style.top=(person.pointer.y*frame.clientHeight+frame.offsetTop)+'px';
        pointer.dataset.name=person.name;
        host.append(pointer);
      }
    }
  }
}

async function catchUpLiveCheckpoint(session){
  if(session.pending.length || session.applying)return;
  const current=await roleRequest('file-open',session.id);
  const file=files.find(item=>item.id===session.fileId);
  if(!file || !current?.file)return;
  if(file.type==='Note'){
    const input=noteSurface();
    const next=current.file.content || '';
    session.applying=true;
    session.noteCrdt=createTextCrdt(next);
    session.noteCrdt.kind='note-text';
    session.noteText=next;
    const updated={...file,content:next,note:current.file.note || file.note,updated:Date.now()};
    save(files.map(item=>item.id===updated.id?updated:item),{background:true,sharedRefresh:true});
    activeEditor?.acceptAssistantFile?.(updated);
    if(input && input.value!==next){
      const start=input.selectionStart,end=input.selectionEnd;
      input.value=next;
      input.setSelectionRange(Math.min(start,next.length),Math.min(end,next.length));
    }
    session.applying=false;
    return;
  }
  if(officeDefaults[file.type]){
    session.officeReady=false;
    const snapshot=await officeRequest('live-snapshot');
    if(snapshot)seedOfficeSnapshot(session,snapshot);
  }
}

async function startLiveSession(file,user,remote){
  stopLiveSession(file.id);
  const session={
    fileId:file.id,id:remote.id,user,role:remote.role,seq:0,pending:[],people:[],
    presence:{color:liveColor(user),typing:false,view:{},pointer:null},
    applying:false,closed:false,caughtUp:false,alignCheckpoint:false,appliedCheckpoint:0,seen:new Set(),
    inFlight:[],failed:false
  };
  session.queueOps=ops=>{
    if(session.role==='viewer')return;
    session.pending.push(...ops);
  };
  sharedEditingSessions.get(file.id) && Object.assign(sharedEditingSessions.get(file.id),{live:session});
  liveSessions.set(file.id,session);
  if(officeDefaults[file.type]){
    void (async()=>{
      for(let attempt=0;attempt<200 && !session.officeReady && !session.closed;attempt++){
        const snapshot=await officeRequest('live-snapshot');
        if(snapshot)seedOfficeSnapshot(session,snapshot);
        else await new Promise(resolve=>setTimeout(resolve,250));
      }
    })();
  }
  const tick=async()=>{
    if(session.closed)return;
    try{
      if(file.type==='Note')bindNoteLive(session);
      if(officeDefaults[file.type]){
        bindOfficeLive(session);
        if(!session.officeReady){
          const snapshot=await officeRequest('live-snapshot');
          if(snapshot)seedOfficeSnapshot(session,snapshot);
        }
        await captureOfficeOps(session);
      }
      const sharedHold=sharedEditingSessions.get(file.id);
      if(session.alignCheckpoint){
        session.pending.length=0;
        if(file.type==='Note'){
          const current=files.find(item=>item.id===session.fileId);
          const input=noteSurface();
          const text=current?.content ?? input?.value ?? '';
          reseedNoteLive(session,text);
          if(input && input.value!==text){
            session.applying=true;
            input.value=text;
            session.applying=false;
          }
        }
      }
      const holdRemote=!navigator.onLine || Boolean(sharedHold?.liveHold);
      const ops=holdRemote || session.alignCheckpoint?[]:session.pending.splice(0,40);
      session.inFlight=ops;
      const query={since:session.seq};
      const payload={presence:session.presence,ops,since:session.seq};
      const live=await roleRequest('file-live',session.id,payload,query);
      session.inFlight=[];
      session.failed=false;
      session.people=live.people || [];
      session.role=live.role || session.role;
      const skipCheckpointed=!session.caughtUp || session.alignCheckpoint;
      if(!session.ready){
        session.ready=true;
        session.seq=Math.max(session.seq,live.checkpointSeq || 0);
      }
      if(live.reset){
        session.seq=live.checkpointSeq || 0;
        await catchUpLiveCheckpoint(session);
      }
      if(session.alignCheckpoint){
        session.seq=Math.max(session.seq,live.checkpointSeq || 0);
        session.appliedCheckpoint=live.checkpointSeq || 0;
        session.alignCheckpoint=false;
      }else if(file.type==='Note' && (live.checkpointSeq || 0)>(session.appliedCheckpoint || 0) && !session.pending.length){
        const input=noteSurface();
        if(input)reseedNoteLive(session,input.value);
        session.appliedCheckpoint=live.checkpointSeq || 0;
      }
      session.caughtUp=true;
      const remoteOps=[];
      if(!holdRemote){
        for(const op of live.ops || []){
          session.seq=Math.max(session.seq,op.seq);
          if((skipCheckpointed && op.seq<=(live.checkpointSeq || 0)) || session.seen.has(op.id) || op.user===session.user)continue;
          session.seen.add(op.id);
          remoteOps.push(op);
        }
      }
      const officeOps=[];
      for(const op of remoteOps){
        if(op.kind.startsWith('note-'))applyNoteRemote(session,op);
        else officeOps.push(op);
      }
      if(officeOps.length)await applyOfficeRemote(session,officeOps);
      if(remoteOps.length)activeEditor?.scheduleSave?.();
      renderLivePeople(session);
      if(typeof showSharedPeople==='function')showSharedPeople(session.people,session.user);
    }catch{
      if(session.inFlight?.length)session.pending.unshift(...session.inFlight);
      session.inFlight=[];
      session.failed=true;
      const shared=sharedEditingSessions.get(file.id);
      if(shared && !navigator.onLine)shared.liveHold=true;
    }
    if(!session.closed)session.timer=setTimeout(tick,document.hidden?1200:350);
  };
  tick();
  return session;
}

function stopLiveSession(fileId){
  const session=liveSessions.get(fileId);
  if(!session)return;
  session.closed=true;
  clearTimeout(session.timer);
  liveSessions.delete(fileId);
}

function alignLiveSession(fileId){
  const session=liveSessions.get(fileId);
  if(session)session.alignCheckpoint=true;
}

async function checkpointLiveSession(file,saved){
  const session=liveSessions.get(file.id);
  if(!session || session.role==='viewer')return;
  try{
    const live=await roleRequest('file-live',session.id,{checkpoint:{seq:session.seq,contentVersion:saved.contentVersion},since:session.seq,presence:session.presence});
    if(session.noteCrdt){
      const input=noteSurface();
      reseedNoteLive(session,input?.value ?? session.noteText);
      session.appliedCheckpoint=live.checkpointSeq || session.seq;
    }
  }catch{}
}

const liveSessions=new Map();

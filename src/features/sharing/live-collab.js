// Keep the room’s color IDs stable. Each pair is the dark- and light-mode shade.
const livePalette=new Map([
  ['#5b8def',['#79b8ff','#1753b5']], // Blue
  ['#e07a5f',['#ffa575','#943c14']], // Orange
  ['#81b29a',['#80dd82','#27602c']], // Green
  ['#c08457',['#ffbe61','#8a4800']], // Amber
  ['#9b6bdf',['#c4a5ff','#6236b3']], // Violet
  ['#2a9d8f',['#55dcc0','#006459']], // Teal
  ['#d62828',['#ff887e','#a62824']], // Coral red
  ['#457b9d',['#6adeff','#005b77']], // Cyan
  ['#db4d81',['#ff92ac','#a01f57']], // Rose
  ['#879d29',['#d2e867','#495a00']]  // Lime
]);
const liveColorIds=[...livePalette.keys()];
function liveColor(user){
  let hash=0;
  for(const char of String(user || ''))hash=(hash*31+char.charCodeAt(0))>>>0;
  return liveColorIds[hash%liveColorIds.length];
}
function applyLiveColor(node,color){
  if(typeof color!=='string' || !/^#[0-9a-f]{6}$/i.test(color))return;
  const id=color.toLowerCase();
  const shades=livePalette.get(id);
  node.classList.add('live-tinted');
  node.style.setProperty('--live-source-color',id);
  if(shades){
    node.style.setProperty('--live-dark',shades[0]);
    node.style.setProperty('--live-light',shades[1]);
  }else{
    node.style.removeProperty('--live-dark');
    node.style.removeProperty('--live-light');
  }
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

function translateDocOp(crdt,op){
  const payload=op.payload || {};
  if(payload.op==='insert'){
    crdt.apply(op);
    const first=payload.ids?.[0];
    const index=first?Math.max(0,crdt.indexOf(first)-1):crdt.indexOf(payload.after || 'start');
    return [{...op,payload:{...payload,index}}];
  }
  if(payload.op==='delete'){
    const translated=[];
    const indexes=(payload.ids || []).map(id=>crdt.indexOf(id)-1).filter(index=>index>=0).sort((a,b)=>b-a);
    for(const index of indexes)translated.push({...op,id:op.id+'-'+index,payload:{op:'delete',index,length:1}});
    crdt.apply(op);
    return translated;
  }
  return [];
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

const liveClickDuration=2400,liveTypingDuration=3000;
function markLiveTyping(session){
  session.typingUntil=performance.now()+liveTypingDuration;
  session.presence.pointer=null;
}
function recordLiveClick(session,surface,x,y){
  session.typingUntil=0;
  session.pointerUntil=performance.now()+liveClickDuration;
  session.presence.pointer={action:'click',surface,x,y};
}

function noteLiveMeta(note){
  return {labels:note?.labels || [],color:note?.color,hideCompleted:note?.hideCompleted,items:note?.items || []};
}

function bindNoteLive(session){
  const input=noteSurface();
  if(!input || session.noteBound===input)return;
  session.noteBound=input;
  session.noteCrdt=createTextCrdt(input.value);
  session.noteCrdt.kind='note-text';
  session.noteText=input.value;
  const initial=activeEditor?.readFile?.()?.note;
  session.noteMeta=JSON.stringify(noteLiveMeta(initial));
  session.noteSketch=JSON.stringify(initial?.sketch || []);
  const events={signal:session.events.signal};
  const readCaret=()=>{
    session.presence.view={kind:'note',start:input.selectionStart,end:input.selectionEnd};
  };
  const publish=()=>{
    if(session.applying || session.role==='viewer')return;
    const ops=textDiffOps(session.noteCrdt,input.value,session.user);
    session.noteText=input.value;
    if(ops.length)session.queueOps(ops);
    markLiveTyping(session);
    readCaret();
  };
  input.addEventListener('input',publish,events);
  input.addEventListener('keyup',readCaret,events);
  input.addEventListener('click',event=>{
    const box=input.getBoundingClientRect();
    recordLiveClick(session,'note',(event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height);
    readCaret();
  },events);
  input.addEventListener('blur',()=>{session.typingUntil=0;},events);
  input.addEventListener('scroll',()=>renderLivePeople(session),{...events,passive:true});
  const form=input.closest('form');
  form?.addEventListener('input',()=>{
    if(session.applying || session.role==='viewer')return;
    const file=typeof activeEditor?.readFile==='function'?activeEditor.readFile():null;
    if(!file || file.type!=='Note')return;
    const meta=noteLiveMeta(file.note);
    const sketch=file.note?.sketch || [];
    if(JSON.stringify(meta)!==session.noteMeta){
      session.noteMeta=JSON.stringify(meta);
      session.queueOps([{id:liveId(),kind:'note-meta',payload:meta}]);
    }
    if(JSON.stringify(sketch)!==session.noteSketch){
      session.noteSketch=JSON.stringify(sketch);
      session.queueOps([{id:liveId(),kind:'note-sketch',payload:{sketch}}]);
    }
  },events);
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
    session.noteMeta=JSON.stringify(noteLiveMeta(file.note));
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
      if(session.closed || event.detail?.frame!==session.officeBound)return;
      if(event.detail.kind==='live-view' && event.detail.view){
        session.presence.view=event.detail.view;
        session.writerViewport=event.detail.viewport;
      }
      if(event.detail?.kind==='live-pointer')recordLiveClick(session,'office',event.detail.x,event.detail.y);
    },{signal:session.events.signal});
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
  if(session.applying)return;
  const snapshot=await officeRequest(session.role==='viewer'?'live-view':'live-snapshot');
  if(!snapshot || session.closed)return;
  session.editorReady=true;
  session.presence.view=snapshot.view || session.presence.view;
  session.writerViewport=snapshot.viewport;
  if(session.role==='viewer')return;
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
    if(ops.length){markLiveTyping(session);session.queueOps(ops);}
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
  if(ops.length){markLiveTyping(session);session.queueOps(ops);}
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
      translated.push(...translateDocOp(session.docCrdt,op));
    }
    const applied=await officeRequest('live-apply',{ops:translated});
    if(!applied){
      const current=await officeRequest('live-snapshot');
      if(current?.module==='swriter'){
        session.docCrdt=createTextCrdt(current.text || '');
        session.docCrdt.kind='doc-text';
        session.docText=current.text || '';
      }
      throw Error('The live edit could not be applied.');
    }
    const snapshot=await officeRequest('live-snapshot');
    if(snapshot?.module==='scalc'){
      session.officeCells=Object.fromEntries((snapshot.cells || []).map(cell=>[cell.sheet+'!'+cell.address,cell.value]));
    }else if(snapshot?.module==='swriter'){
      if(!session.docCrdt){session.docCrdt=createTextCrdt(snapshot.text || '');session.docCrdt.kind='doc-text';}
      session.docText=snapshot.text || '';
    }else if(snapshot?.shapes)session.officeShapes=snapshot.shapes;
  }finally{session.applying=false;}
}

function renderLivePeople(session,memberCount,drawOverlays=true){
  const shared=sharedEditingSessions.get(session.fileId);
  const badge=document.querySelector('.shared-save-state');
  if(session.closed || shared?.live!==session || badge?.dataset.file!==session.fileId)return;
  updateSharedParticipants(session.fileId,shared,{people:session.people,memberCount,role:session.role});
  if(drawOverlays)renderLiveOverlays(session,shared.mergeConflict && shared.liveHold?[]:session.people.filter(person=>person.user!==session.user));
}

function noteCaretRects(input,people){
  const paper=input.parentElement,style=getComputedStyle(input),inputBox=input.getBoundingClientRect();
  const mirror=element('div','','live-text-mirror');
  for(const prop of ['font','letterSpacing','wordSpacing','lineHeight','tabSize','textAlign','direction','padding','whiteSpace','overflowWrap','wordBreak']){
    mirror.style[prop]=style[prop];
  }
  mirror.style.width=input.clientWidth+'px';
  mirror.textContent=input.value+'\u200b';
  paper.append(mirror);
  const bounds=mirror.getBoundingClientRect(),result=new Map(),range=document.createRange();
  for(const person of people){
    const index=Math.max(0,Math.min(input.value.length,person.view.end ?? person.view.start));
    range.setStart(mirror.firstChild,index);
    range.collapse(true);
    const rect=range.getClientRects()[0];
    if(!rect)continue;
    const y=rect.top-bounds.top-input.scrollTop;
    if(y+rect.height<0 || y>=input.clientHeight)continue;
    result.set(person.user,{x:inputBox.left+rect.left-bounds.left-input.scrollLeft,y:inputBox.top+y,height:rect.height});
  }
  mirror.remove();
  return result;
}

function renderLiveOverlays(session,people){
  const note=noteSurface(),frame=officeFrame();
  const host=note?.parentElement || frame?.parentElement;
  const active=new Set();
  const overlays=session.overlays;
  if(host && people.length){
    const origin=host.getBoundingClientRect();
    const typing=people.filter(person=>person.typing);
    const noteCarets=note && typing.length?noteCaretRects(note,typing.filter(p=>p.view?.kind==='note' && Number.isFinite(p.view.start))):null;
    const frameBox=frame?.getBoundingClientRect();
    const canvas=frame?.contentDocument?.getElementById('qtcanvas')?.getBoundingClientRect();
    const surface=note?.getBoundingClientRect() || (canvas && {left:frameBox.left+canvas.left,top:frameBox.top+canvas.top,width:canvas.width,height:canvas.height});
    function show(person,kind,position){
      const key=person.user+':'+kind;
      active.add(key);
      let node=overlays.get(key);
      if(!node || node.parentElement!==host){
        node?.remove();
        node=element('span','','live-'+kind);
        node.setAttribute('aria-hidden','true');
        host.append(node);overlays.set(key,node);
      }
      node.dataset.name=person.name;
      applyLiveColor(node,person.color || liveColor(person.user));
      if(kind==='selection'){
        node.textContent=person.name+' · '+person.view.range;
        return;
      }
      node.style.transform='translate('+Math.round(position.x-origin.left)+'px,'+Math.round(position.y-origin.top)+'px)';
      if(position.height)node.style.height=Math.round(position.height)+'px';
      node.classList.toggle('live-label-left',position.x>origin.right-155);
    }
    for(const person of people){
      let caret=noteCarets?.get(person.user);
      const point=person.view?.caret,viewport=session.writerViewport;
      if(canvas && person.typing && point && viewport && point.layout===(viewport.online?viewport.right-viewport.left:0)){
        const {left,top,right,bottom,zoom}=viewport;
        if(point.x>=left && point.x<=right && point.y>=top && point.y<=bottom){
          const scale=zoom/1500; // 1 CSS pixel is 15 twips at 100% zoom.
          caret={x:surface.left+(point.x-left)*scale,y:surface.top+(point.y-top)*scale,height:point.points*zoom/75};
        }
      }
      const click=person.pointer;
      if(caret)show(person,'caret',caret);
      else if(surface && click?.action==='click' && click.surface===(note?'note':'office')){
        show(person,'pointer',{x:surface.left+click.x*surface.width,y:surface.top+click.y*surface.height});
      }
      if(frame && person.view?.range)show(person,'selection');
    }
  }
  for(const [key,node] of overlays){
    if(active.has(key))continue;
    node.remove();overlays.delete(key);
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
    inFlight:[],retryOps:[],failed:false,events:new AbortController(),overlays:new Map(),typingUntil:0,pointerUntil:0
  };
  session.queueOps=ops=>{
    if(session.role==='viewer')return;
    session.pending.push(...ops);
  };
  sharedEditingSessions.get(file.id) && Object.assign(sharedEditingSessions.get(file.id),{live:session});
  liveSessions.set(file.id,session);
  const editsPaused=()=>{
    const shared=sharedEditingSessions.get(file.id);
    return shared?.mergeConflict && shared.liveHold;
  };
  const tick=async()=>{
    if(session.closed || session.polling)return;
    session.polling=true;
    try{
      // Announce the editor before waiting for the Office engine or its first snapshot.
      if(!editsPaused()){
        if(file.type==='Note')bindNoteLive(session);
        if(session.ready && officeDefaults[file.type]){
          bindOfficeLive(session);
          await captureOfficeOps(session);
        }
      }
      if(session.closed)return;
      const sharedHold=sharedEditingSessions.get(file.id);
      if(sharedHold?.live!==session){stopLiveSession(file.id);return;}
      const waitingForEditor=officeDefaults[file.type] && !session.editorReady;
      const presenceOnly=editsPaused() || waitingForEditor;
      if(!presenceOnly && session.alignCheckpoint && file.type==='Note'){
        session.pending.length=0;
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
      const holdRemote=!navigator.onLine || Boolean(sharedHold?.liveHold);
      const ops=presenceOnly || holdRemote || (session.alignCheckpoint && file.type==='Note')?[]:session.pending.splice(0,40);
      session.inFlight=ops;
      const query={since:session.seq};
      session.presence.typing=performance.now()<session.typingUntil;
      if(performance.now()>=session.pointerUntil)session.presence.pointer=null;
      const payload={presence:presenceOnly?{color:session.presence.color}:session.presence,ops,since:session.seq};
      const signal=AbortSignal.any([session.events.signal,AbortSignal.timeout(8000)]);
      const live=await roleRequest('file-live',session.id,payload,query,signal);
      if(session.closed)return;
      session.inFlight=[];
      session.failed=false;
      session.people=live.people || [];
      session.rosterAt=performance.now();
      session.role=live.role || session.role;
      renderLivePeople(session,live.memberCount,false);
      session.ready=true;
      if(editsPaused() || waitingForEditor){
        renderLiveOverlays(session,[]);
        return;
      }
      const skipCheckpointed=!session.caughtUp || session.alignCheckpoint;
      if(!session.caughtUp)session.seq=Math.max(session.seq,live.checkpointSeq || 0);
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
      const officeOps=[...(session.retryOps || [])];
      session.retryOps=[];
      if(!holdRemote){
        for(const op of live.ops || []){
          session.seq=Math.max(session.seq,op.seq);
          if((skipCheckpointed && op.seq<=(live.checkpointSeq || 0)) || session.seen.has(op.id) || op.user===session.user)continue;
          session.seen.add(op.id);
          remoteOps.push(op);
        }
      }
      for(const op of remoteOps){
        if(op.kind.startsWith('note-'))applyNoteRemote(session,op);
        else officeOps.push(op);
      }
      if(officeOps.length){
        try{await applyOfficeRemote(session,officeOps);}
        catch(error){
          session.retryOps=officeOps;
          for(const op of officeOps)session.seen.delete(op.id);
          throw error;
        }
      }
      if(remoteOps.length)activeEditor?.scheduleSave?.();
      if(!session.closed)renderLiveOverlays(session,session.people.filter(person=>person.user!==session.user));
    }catch(error){
      if(session.closed)return;
      if(session.inFlight?.length)session.pending.unshift(...session.inFlight);
      session.inFlight=[];
      session.failed=true;
      if(error.status===403 || error.status===404){
        session.people=[];
        renderLivePeople(session);
        sharedEditStatus(file.id,'Shared access removed');
        stopLiveSession(file.id);
        return;
      }
      if(session.people.length && performance.now()-session.rosterAt>8000){
        session.people=[];
        renderLivePeople(session);
      }
      const shared=sharedEditingSessions.get(file.id);
      if(shared && !navigator.onLine)shared.liveHold=true;
    }finally{
      session.polling=false;
      if(!session.closed)session.timer=setTimeout(tick,document.hidden?1200:350);
    }
  };
  const wake=()=>{
    if(document.hidden || session.closed || session.polling)return;
    clearTimeout(session.timer);
    void tick();
  };
  const options={signal:session.events.signal};
  window.addEventListener('focus',wake,options);
  window.addEventListener('online',wake,options);
  document.addEventListener('visibilitychange',wake,options);
  void tick();
  return session;
}

function stopLiveSession(fileId){
  const session=liveSessions.get(fileId);
  if(!session)return;
  session.closed=true;
  session.events.abort();
  clearTimeout(session.timer);
  liveSessions.delete(fileId);
  renderLiveOverlays(session,[]);
}

function alignLiveSession(fileId){
  const session=liveSessions.get(fileId);
  if(session)session.alignCheckpoint=true;
}

async function checkpointLiveSession(file,saved){
  const session=liveSessions.get(file.id);
  const shared=sharedEditingSessions.get(file.id);
  if(!session || session.role==='viewer' || shared?.mergeConflict && shared.liveHold)return;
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

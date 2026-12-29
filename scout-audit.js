// A duplicate-file check is local to the selected Space scope. Neither
// file contents nor fingerprints need to go to the model.
const scoutFileAudit=(()=>{
  const matches=text=>/^(?:please )?(?:find|show(?: me)?|audit|check(?: for)?|scan(?: for)?|review|clean up|remove|delete)(?: all| any| my| the)* (?:exact )?duplicate files(?: in (?:my |the )?(?:workspace|space|current folder|this folder))?[.!?]*$/i.test(text.trim());
  function eligible(file){
    return file && !file.trash && !file.assistantChat && !isContainer(file) &&
      !file.sharedDocument && !existingSharedId(file) && !file.archived && !file.meetingId &&
      !file.officeVersions?.length && !file.tasks?.length && !file.responses?.length &&
      !scoutEditors().some(({editor})=>editor.routeFile?.id===file.id);
  }
  async function key(file){
    // Compare actual native bytes, never the search excerpt or the thumbnail.
    const bytes=file.officeBlob?await (await savedOfficeBlob(file)).arrayBuffer():
      file.content?new TextEncoder().encode(JSON.stringify(file.content)):null;
    if(!bytes?.byteLength)return;
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    return file.type+'-'+[...new Uint8Array(digest)].join('.');
  }
  function locationOf(file,root){
    const names=[file.name],seen=new Set([file.id]);
    for(let parent=scoutStoredFile(file.parent);parent && !seen.has(parent.id);parent=scoutStoredFile(parent.parent)){
      names.unshift(parent.name);
      seen.add(parent.id);
      if(parent.id===root)break;
    }
    if(!root)names.unshift('Space');
    return names.join(' / ');
  }
  async function scan(request,scope,prompt){
    if(!['workspace','folder'].includes(scope?.mode))throw Error('Choose Space or a folder as the reading scope to check for duplicate files.');
    if(scope.mode==='workspace' && /\b(?:current|this) folder\b/i.test(prompt)){
      scope=assistantScope(undefined,'folder',false);
      if(!scope?.readRoot)throw Error('Open the folder you want me to check in Space.');
    }
    if(scope.mode==='folder' && /\b(?:workspace|space)\b/i.test(prompt))
      throw Error('I can only check the selected folder. Choose Space to check the whole workspace.');
    const seen=new Map(),pairs=[];
    let scanned=0,skipped=0;
    const sources=scope.items.filter(f=>!isContainer(f) && !f.assistantChat && !f.trash).sort((a,b)=>a.updated-b.updated);
    for(const file of sources){
      request.signal.throwIfAborted();
      if(!eligible(file)){skipped++;continue;}
      if(scanned%20===0)setAssistantProgress(request,'Comparing files · '+scanned+' checked');
      const hash=await key(file).catch(()=>null);
      if(!hash){skipped++;continue;}
      scanned++;
      const original=seen.get(hash);
      if(!original){seen.set(hash,file);continue;}
      pairs.push([original,file].map(f=>({id:f.id,updated:f.updated,path:locationOf(f,scope.readRoot)})));
    }
    scoutCheckReading(request);
    const describe=(n,one,many)=>n.toLocaleString()+' '+(n===1?one:many);
    const total=describe(scanned,'file','files');
    const detail=skipped?' I skipped '+describe(skipped,'item','items')+' that I couldn’t safely compare.':'';
    const text='I checked '+total+' and found '+(pairs.length?'**'+describe(pairs.length,'extra copy','extra copies')+'**':'no exact duplicates')+'.'+detail;
    if(!writeAssistantMessage(assistantConversation(request.thread.id),'assistant',text,
      {audit:pairs.length?{pairs,root:scope.readRoot || null,mode:scope.mode}:undefined,finalAnswer:true}))
      throw Error('I couldn’t save the audit results.');
  }
  function result(entry,message,threadId){
    const {pairs,root,mode}=message.audit;
    if(!Array.isArray(pairs) || !pairs.length || !pairs.every(pair=>Array.isArray(pair) && pair.length===2 && pair.every(f=>typeof f?.path==='string')))return;
    const panel=element('section','','scout-draft-pane scout-audit');
    const header=element('header','','scout-draft-header');
    header.append(element('strong','Duplicate files'));
    const list=element('div','','scout-audit-list');
    const selected=new Set();
    for(const pair of pairs){
      const [keep,copy]=pair;
      const row=element('label'),box=element('input');
      box.type='checkbox';
      box.onchange=()=>{
        if(box.checked)selected.add(pair);else selected.delete(pair);
        review.disabled=!selected.size;
        review.textContent=selected.size?'Review '+selected.size+' selected':'Review copies';
      };
      const detail=element('span',copy.path);
      detail.append(element('small','Keep '+keep.path));
      row.append(box,detail);
      list.append(row);
    }
    const error=element('div','','scout-draft-error');
    error.setAttribute('role','alert');
    const controls=element('div','','scout-review-actions');
    const review=button('Review copies',async()=>{
      const chosen=[...selected];
      list.inert=true;
      review.disabled=true;
      error.textContent='';
      try{
        const read=()=>{
          const thread=assistantConversation(threadId);
          if(threadId!==assistantThreadId || !thread || !assistantActionsEnabled() ||
            !sameScoutValue(thread.content.find(m=>m.id===message.id)?.audit,message.audit))
            throw Error('Reopen this check with workspace actions enabled.');
          const currentMode=assistantReadingMode();
          const scope=assistantScope(undefined,mode==='folder' && currentMode==='workspace'?'folder':currentMode,false);
          if(mode!==scope?.mode || root!==(scope.readRoot || null))throw Error('The reading scope changed. Run the check again.');
          const allowed=new Map(scope.items.map(file=>[file.id,file]));
          const originals=new Set(pairs.map(pair=>pair[0].id));
          return chosen.map(pair=>pair.map(({id,updated,path},i)=>{
            const file=allowed.get(id);
            if(!eligible(file) || file.updated!==updated || locationOf(file,root)!==path ||
              i && (originals.has(id) || file.starred || file.pinned || fileTree(file).length>1))
              throw Error('A file changed, is protected or is open. Close it and check again.');
            return file;
          }));
        };
        const checked=read();
        const fields=chosen.flatMap(([keep,copy])=>[['Keep',keep.path],['Trash',copy.path]]);
        const approved=await scoutReviewInChat('Recoverable in Trash','Move to Trash','Move selected copies to Trash?',
          {anchor:panel,fields:[...fields,['Recovery','You can restore these copies from Trash.']]});
        if(!approved)return;
        for(const [keep,copy] of checked){
          const a=await key(keep);
          if(!a || a!==await key(copy))throw Error('These files no longer match. Run the check again.');
        }
        scoutSyncFiles();
        const fresh=read();
        if(!sameScoutValue(checked,fresh))throw Error('The files changed. Run the check again.');
        const at=Date.now(),edits=fresh.map(([keep,before])=>({before,
          after:{...before,trash:{root:before.id,at}},detail:'Moved to Trash · Kept '+locationOf(keep,root)}));
        const moves=new Map(edits.map(edit=>[edit.before.id,edit.after]));
        const receipt={...message,audit:undefined,text:'I moved '+moves.size+' '+(moves.size===1?'copy':'copies')+' to Trash and kept the originals.'};
        scoutAttachChanges(receipt,edits);
        if(!save(files.map(f=>f.id===threadId?{...f,updated:at,content:f.content.map(m=>m.id===message.id?receipt:m)}:moves.get(f.id) || f)))
          throw Error('Couldn’t save the cleanup. Check Space before trying again.');
        syncAssistantConversation();
      }catch(e){error.textContent=e.message;}
      finally{list.inert=false;review.disabled=!selected.size;}
    },'scout-approve');
    review.disabled=true;
    controls.append(review);
    panel.append(header,list,error,controls);
    entry.append(panel);
  }
  return {matches,scan,result};
})();

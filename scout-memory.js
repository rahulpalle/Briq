// Opt-in memories are account scoped. Project memories are sent only for the selected project.
const scoutMemoryKey='synchronous.scoutMemories';
function scoutMemories(){
  const saved=JSON.parse(workspaceStorage.getItem(scoutMemoryKey) || '[]');
  return Array.isArray(saved)?saved:[];
}
function scoutRecall(project,query){
  if(workspacePreference('assistantMemory')!=='true')return [];
  const eligible=scoutMemories().filter(item=>item && typeof item.text==='string' && (!item.project || item.project===project));
  const ranked=scoutKnowledge.rank(eligible.map(item=>({name:item.text,updated:item.at,item})),query,{contents:false});
  const weight=row=>row.score+(row.file.item.project?2:0);
  const ordered=ranked.sort((a,b)=>weight(b)-weight(a)||b.file.updated-a.file.updated);
  return [...new Set(ordered.map(row=>row.file.name))].slice(0,8);
}
async function scoutMemoryCommand(prompt,project,request){
  const save=/^(?:please )?remember (?:that |this:\s*|for this (project|folder):?\s+)(.+)$/is.exec(prompt);
  const forget=/^forget (?:memory )?#?(\d+)\s*$/i.exec(prompt);
  const list=/^(?:list|show)(?: my)? (?:scout )?memories[.?]?$/i.test(prompt);
  const clear=/^forget all (?:my )?(?:scout )?memories[.!]?$/i.test(prompt);
  if(!save && !forget && !list && !clear)return;
  const before=workspaceStorage.getItem(scoutMemoryKey),items=scoutMemories();
  if(list)return items.length?items.map((item,index)=>(index+1)+'. '+(item.project?'['+(scoutStoredFile(item.project)?.name || 'Folder')+'] ':'')+item.text).join('\n')+'\n\nUse “Forget memory 1” to remove an entry.':'No saved Scout memories.';
  let result;
  if(save){
    if(save[1] && !project)throw Error('Choose a project folder first.');
    const text=save[2].trim(),folder=save[1]?project:null;
    if(!text || text.length>500 || items.length>=100)throw Error('Use up to 500 characters per memory and keep at most 100 entries.');
    if(items.some(item=>item.text===text && item.project===folder))return 'This memory is already saved.';
    const enabled=workspacePreference('assistantMemory')==='true';
    await scoutApprove(request,(enabled?'':'Enable saved instructions and memory? ')+
      'Include this in future Scout requests '+(folder?'for “'+scoutStoredFile(folder)?.name+'”':'across your chats')+'?\n\n'+text,'Remember');
    items.push({text,project:folder,at:Date.now()});
    result='Saved this memory'+(folder?' for the selected folder':'')+'. Say “Show my memories” to review it.';
  }else{
    const index=Number(forget?.[1])-1;
    if(!clear && !items[index])throw Error('Use “Show my memories” to find the memory number.');
    await scoutApprove(request,clear?'Forget all Scout memories?':'Forget “'+items[index].text+'”?','Forget');
    if(clear)items.length=0;else items.splice(index,1);
    result=clear?'Cleared all Scout memories.':'Removed the memory.';
  }
  if(before!==workspaceStorage.getItem(scoutMemoryKey))throw Error('The memory list changed. Check it and retry.');
  workspaceStorage.setItem(scoutMemoryKey,JSON.stringify(items));
  if(save && workspacePreference('assistantMemory')!=='true')setWorkspacePreference('assistantMemory','true');
  window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:scoutMemoryKey}));
  return result;
}

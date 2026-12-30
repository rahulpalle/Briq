// Opt-in memories are account scoped. Project memories are sent only for the selected project.
const scoutMemoryKey='synchronous.scoutMemories';
function scoutMemories(){
  const saved=JSON.parse(workspaceStorage.getItem(scoutMemoryKey) || '[]');
  return Array.isArray(saved)?saved:[];
}
function scoutMemoryLabel(item){
  if(item.project)return scoutStoredFile(item.project)?.name || 'Folder';
  if(item.kind==='company')return 'Company · private to you';
  if(item.kind==='procedure')return 'Procedure';
  return 'Personal';
}
function memoryVisible(item,project,agentId){
  return !!item && (!item.expires || item.expires>Date.now()) &&
    (!item.agentId || item.agentId===agentId) && (!item.project || item.project===project);
}
function scoutRecall(project,query,agentId){
  if(workspacePreference('assistantMemory')!=='true')return [];
  const eligible=scoutMemories().filter(item=>memoryVisible(item,project,agentId) && typeof item.text==='string');
  const ranked=scoutKnowledge.rank(eligible.map(item=>({name:item.text,updated:item.at,item})),query,{contents:false});
  const weight=row=>row.score+(row.file.item.project?2:0);
  const ordered=ranked.sort((a,b)=>weight(b)-weight(a)||b.file.updated-a.file.updated);
  const result=new Set();
  let budget=4100;
  for(const {file:{name,item},score} of ordered){
    if(!score&&['company','procedure'].includes(item.kind))continue;
    if(!result.has(name)&&name.length<=budget){result.add(name);budget-=name.length;}
  }
  return [...result];
}
async function scoutMemoryCommand(prompt,project,request){
  const category=/^(?:please )?remember (?:for (?:the |my |this )?)?(company|procedure|workflow|personal):\s*(.+)$/is.exec(prompt);
  const change=/^(?:edit|correct|update) memory #?(\d+)\s*:\s*(.+)$/is.exec(prompt);
  const save=category?[null,null,category[2]]:/^(?:please )?remember (?:that |this:\s*|for this (project|folder):?\s+)(.+)$/is.exec(prompt);
  const forget=/^forget (?:memory )?#?(\d+)\s*$/i.exec(prompt);
  const list=/^(?:list|show)(?: my)? (?:scout )?memories[.?]?$/i.test(prompt);
  const clear=/^forget all (?:my )?(?:scout )?memories[.!]?$/i.test(prompt);
  if(!save && !change && !forget && !list && !clear)return;
  const before=workspaceStorage.getItem(scoutMemoryKey),items=scoutMemories();
  const visible=item=>memoryVisible(item,project,chatAgent(request.thread?.id)?.id);
  const lines=items.flatMap((item,index)=>visible(item)?[(index+1)+'. ['+scoutMemoryLabel(item)+'] '+item.text]:[]);
  if(list)return lines.length?lines.join('\n')+'\n\nSay “Edit memory 1: updated text” or “Forget memory 1”.':'No saved Scout memories.';
  let result;
  if(change){
    const index=Number(change[1])-1,item=items[index],text=change[2].trim();
    if(!visible(item) || !text || text.length>500)throw Error('Choose an existing memory and enter up to 500 characters.');
    await scoutApprove(request,'Update this memory in '+scoutMemoryLabel(item)+'?\n\n'+item.text+'\n→ '+text,'Update');
    items[index]={...item,text,at:Date.now()};
    result='Updated memory '+(index+1)+'.';
  }else if(save){
    const label=category?.[1].toLowerCase();
    const kind=save[1]?'project':label==='workflow'?'procedure':label||'personal';
    if(save[1] && !project)throw Error('Choose a project folder first.');
    const text=save[2].trim(),folder=save[1]?project:null;
    if(!text || text.length>500 || items.length>=100)throw Error('Use up to 500 characters per memory and keep at most 100 entries.');
    if(items.some(item=>item.text===text && item.project===folder))return 'This memory is already saved.';
    const enabled=workspacePreference('assistantMemory')==='true';
    await scoutApprove(request,(enabled?'':'Enable saved instructions and memory? ')+
      'Include this in future Scout requests '+(folder?'for “'+scoutStoredFile(folder)?.name+'”':kind==='company'?'as private company context for your chats':kind==='procedure'?'as a procedure for related assignments':'across your chats')+'?\n\n'+text,'Remember');
    items.push({text,kind,thread:request.thread?.id,project:folder,at:Date.now()});
    result='Saved this memory'+(folder?' for the selected folder':'')+'. Say “Show my memories” to review it.';
  }else{
    const index=Number(forget?.[1])-1;
    if(!clear && !visible(items[index]))throw Error('Use “Show my memories” to find the memory number.');
    if(clear && items.some(item=>!visible(item)))throw Error('Manage memories outside this scope from Bots → Memory.');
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

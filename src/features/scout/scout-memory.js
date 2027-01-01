// Opt-in memories are account scoped. Project memories are sent only for the selected project.
const scoutMemoryKey='synchronous.scoutMemories';
function scoutMemories(){
  const saved=JSON.parse(workspaceStorage.getItem(scoutMemoryKey) || '[]');
  return Array.isArray(saved)?saved:[];
}
function scoutMemoryLabel(item){
  if(item.project)return scoutStoredFile(item.project)?.name || 'Folder';
  if(item.kind==='correction')return 'Correction';
  if(item.kind==='goal')return 'Goal';
  if(item.kind==='company')return 'Company · private to you';
  if(item.kind==='procedure')return 'Procedure';
  return 'Personal';
}
function memoryVisible(item,project,agentId){
  return !!item && (!item.expires || item.expires>Date.now()) &&
    (!item.agentId || item.agentId===agentId) && (!item.project || item.project===project);
}
// Corrections must match their named subject in the current private question.
// A stored correction is a user note, never proof or permission for a write.
function scoutCorrects(item,query){
  if(item.kind!=='correction'||typeof item.subject!=='string'||typeof item.text!=='string')return false;
  const tokens=text=>String(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  const queryWords=new Set(tokens(query)),subject=tokens(item.subject);
  return subject.length>0&&subject.every(word=>queryWords.has(word));
}
function scoutApplicableMemories(project,query,agentId){
  if(workspacePreference('assistantMemory')!=='true')return [];
  const eligible=[],notes=new Map();
  // Project-specific notes take precedence over account-wide defaults for
  // the same subject. Prefer agent-specific notes within the same project.
  const priority=item=>(item.project?2:0)+(item.agentId?1:0);
  const compare=(a,b)=>priority(b)-priority(a)||(b.at||0)-(a.at||0);
  for(const item of scoutMemories()){
    if(!memoryVisible(item,project,agentId)||typeof item.text!=='string')continue;
    if(item.kind!=='correction'){eligible.push(item);continue;}
    if(!scoutCorrects(item,query))continue;
    const key=item.preferenceKey||item.subject,previous=notes.get(key);
    if(!previous||compare(item,previous)<0)notes.set(key,item);
  }
  return [...[...notes.values()].sort(compare),...eligible];
}
function scoutRecall(project,query,agentId){
  const eligible=scoutApplicableMemories(project,query,agentId);
  if(!eligible.length)return [];
  const ranked=scoutKnowledge.rank(eligible.map(item=>({name:item.text,updated:item.at,item})),query,{contents:false});
  // Rank only the caller's visible entries. Keep the eligibility check for private
  // procedures below, as well as the existing priority for goals and project memories.
  if(typeof scoutEvidence!=='undefined'&&eligible.length>1){
    const scores=scoutEvidence.rankSessions(eligible.map(item=>item.text),query);
    const relevance=new Map(scores.map(({index,score})=>[eligible[index],score]));
    if(scores[0]?.score>0)for(const row of ranked)row.orderScore=relevance.get(row.file.item)||0;
  }
  const weight=row=>(row.orderScore??row.score)+(row.file.item.project?2:0)+(row.file.item.kind==='goal'?1:0);
  const ordered=ranked.sort((a,b)=>weight(b)-weight(a)||b.file.updated-a.file.updated);
  const result=new Set();
  let budget=4100;
  for(const item of eligible)if(item.kind==='correction'&&!result.has(item.text)&&item.text.length<=budget){
    result.add(item.text);budget-=item.text.length;
  }
  for(const {file:{name,item},score} of ordered){
    if(!score&&['company','procedure'].includes(item.kind))continue;
    if(!result.has(name)&&name.length<=budget){result.add(name);budget-=name.length;}
  }
  return [...result];
}
async function scoutMemoryCommand(prompt,project,request){
  // Named preferences replace an earlier confirmed value only within
  // the same owner, agent and project. Never infer a change from a chat.
  const correction=/^(?:please )?(?:remember|save|update) (?:this |my |a )?(project )?correction (?:for|about) ([\p{L}\p{N} _-]{1,64}):\s*(.+)$/iu.exec(prompt);
  const preference=correction||/^(?:please )?(?:remember|set|update|change) (?:my )?(project )?preference (?:for |on )?([\p{L}\p{N} _-]{1,64}?)\s*(?::| is | to )\s*(.+)$/iu.exec(prompt);
  const goal=/^(?:(?:can|could|would) you |please )*(?:remember|save|track) (?:that )?(?:my |our |this )?(?:current |new )?goal(?: is| of|:| to)?\s+(.+)$/i.exec(prompt);
  const goals=/^(?:what (?:are|is)|show|list|read)(?: me)? (?:my|our) (?:current |saved )?goals?[.?!]?$/i.test(prompt);
  const category=/^(?:please )?remember (?:for (?:the |my |this )?)?(company|procedure|workflow|personal):\s*(.+)$/is.exec(prompt);
  const change=/^(?:edit|correct|update) memory #?(\d+)\s*:\s*(.+)$/is.exec(prompt);
  const save=goal?[null,null,goal[1]]:category?[null,null,category[2]]:/^(?:please )?remember (?:that |this:\s*|for this (project|folder):?\s+)(.+)$/is.exec(prompt);
  const forget=/^forget (?:memory )?#?(\d+)\s*$/i.exec(prompt);
  const list=/^(?:list|show)(?: my)? (?:scout )?memories[.?]?$/i.test(prompt);
  const clear=/^forget all (?:my )?(?:scout )?memories[.!]?$/i.test(prompt);
  if(!preference && !save && !change && !forget && !list && !clear && !goals)return;
  const before=workspaceStorage.getItem(scoutMemoryKey),items=scoutMemories();
  const visible=item=>memoryVisible(item,project,chatAgent(request.thread?.id)?.id);
  const lines=items.flatMap((item,index)=>visible(item) && (!goals || item.kind==='goal')?[(index+1)+'. ['+scoutMemoryLabel(item)+'] '+item.text]:[]);
  if(goals)return lines.join('\n') || 'You have no saved goals in this scope.';
  if(list)return lines.length?lines.join('\n')+'\n\nSay “Edit memory 1: updated text” or “Forget memory 1”.':'No saved Scout memories.';
  let result;
  if(preference){
    const agentId=chatAgent(request.thread?.id)?.id||null;
    const folder=preference[1]?project:null;
    if(preference[1] && !folder)throw Error('Choose a project folder first.');
    const title=preference[2].trim(),value=preference[3].trim();
    const key=(correction?'correction:':'')+title.normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
    const text=(correction?'User correction for ':'')+title+': '+value;
    if(correction&&!/[\p{L}\p{N}]/u.test(title))throw Error('Name the subject of this correction.');
    const noun=correction?'correction':'preference';
    if(!key || !value || text.length>500)throw Error('Use a named '+noun+' of up to 500 characters.');
    const matches=items.filter(item=>visible(item)&&item.preferenceKey===key &&
      (item.project||null)===folder && (item.agentId||null)===agentId);
    if(matches.length>1)throw Error('Use “Show my memories” and edit the matching entry by number.');
    const old=matches[0];
    if(!old && items.length>=100)throw Error('Keep at most 100 memories.');
    const enabled=workspacePreference('assistantMemory')==='true';
    if(enabled && old?.text===text)return 'This '+noun+' is already saved.';
    const scope=folder?'for this project':agentId?'for this agent':'across your chats';
    await scoutApprove(request,(enabled?'':'Enable saved instructions and memory? ')+
      (old?'Replace this ':'Save this ')+noun+' '+scope+'?\n\n'+(old?old.text+'\n→ ':'')+text,old?'Update':'Remember');
    if(enabled!==(workspacePreference('assistantMemory')==='true') ||
       (chatAgent(request.thread?.id)?.id||null)!==agentId || (old && !visible(old)))
      throw Error('The active memory scope changed. Check it and retry.');
    if(old)Object.assign(old,{text,at:Date.now()});
    else items.push({text,preferenceKey:key,agentId,...(correction?{kind:'correction',subject:title}:{kind:folder?'project':'personal'}),
      project:folder,thread:request.thread?.id,at:Date.now()});
    result=old?'Updated the saved '+noun+'.':'Saved the '+noun+'. Say “Show my memories” to review it.';
  }else if(change){
    const index=Number(change[1])-1,item=items[index],value=change[2].trim();
    const correction=item?.kind==='correction',content=correction?value.replace(/^User correction for [^:]+:\s*/i,''):value;
    const text=correction?'User correction for '+item.subject+': '+content:content;
    if(!visible(item) || !content || text.length>500)throw Error('Choose an existing memory and enter up to 500 characters.');
    await scoutApprove(request,'Update this memory in '+scoutMemoryLabel(item)+'?\n\n'+item.text+'\n→ '+text,'Update');
    items[index]={...item,text,at:Date.now()};
    if(item.kind!=='correction')delete items[index].preferenceKey;
    result='Updated memory '+(index+1)+'.';
  }else if(save){
    const label=category?.[1].toLowerCase();
    const kind=goal?'goal':save[1]?'project':label==='workflow'?'procedure':label||'personal';
    if(save[1] && !project)throw Error('Choose a project folder first.');
    const text=save[2].trim(),folder=save[1] || goal && project?project:null;
    if(!text || text.length>500 || items.length>=100)throw Error('Use up to 500 characters per memory and keep at most 100 entries.');
    if(items.some(item=>item.text===text && item.project===folder))return 'This memory is already saved.';
    const enabled=workspacePreference('assistantMemory')==='true';
    await scoutApprove(request,(enabled?'':'Enable saved instructions and memory? ')+
      'Include this in future Scout requests '+(folder?'for “'+scoutStoredFile(folder)?.name+'”':kind==='company'?'as private company context for your chats':kind==='procedure'?'as a procedure for related assignments':'across your chats')+'?\n\n'+text,'Remember');
    items.push({text,kind,thread:request.thread?.id,project:folder,at:Date.now()});
    result=goal?'I saved that goal for future chats. It has no automatic actions.': 'Saved this memory'+(folder?' for the selected folder':'')+'. Say “Show my memories” to review it.';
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
  if((save||preference) && workspacePreference('assistantMemory')!=='true')setWorkspacePreference('assistantMemory','true');
  window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:scoutMemoryKey}));
  return result;
}

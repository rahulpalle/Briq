// Each Briq tab owns its foreground requests. Keep only the existing chat
// history and pending job receipts on disk.
function liveScoutRequests(){
  return [...assistantRequests.values()].map(r=>({thread:r.thread.id,promptId:r.promptId,at:r.thread.updated}));
}

const agentTools=(()=>{
  const store=toolRecords('agentWorkflows');
  const sections=[
    ['agents','Agents','agents'],['','Workflows','workflow'],['skills','Skills','skill'],['logs','Logs','libraryList'],
    ['active-runs','Active runs','activity'],['triggers','Triggers','scheduledMail'],['memory','Memory','brain']
  ];
  const choices=[
    ['Workflow','workflow',()=>workflow(),''],['Skill','skill',()=>skillEditor(),'skills'],
    ['Trigger','scheduledMail',()=>triggerEditor(),'triggers'],['Memory','brain',()=>memoryEditor(),'memory']
  ];
  const tool={icon:'agents',store,sections,createMenu:()=>choices.map(row=>row.slice(0,3))};
  const observes=key=>[scoutSkillsKey,scoutMemoryKey,scoutPendingKey,'synchronous.assistantMemory'].includes(key) ||
    key?.startsWith('briq.preferences.') || key==='scout-runs' && ['active-runs','logs'].includes(workspaceTools.selection('Agents').section);
  const stamp=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  const change=key=>window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:key}));
  const contexts=()=>{
    const host=scoutHost();
    return [host,...Array.from(host.document.querySelectorAll('iframe.live-tab-body,iframe#scout-chat-drawer'),frame=>frame.contentDocument?.defaultView).filter(Boolean)];
  };
  function runsChanged(){
    for(const owner of contexts())owner.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:'scout-runs'}));
  }
  function textField(form,label,value,max,multiline=false){
    const input=field(label,multiline?'textarea':'input',value || '',form);
    input.required=true;
    input.maxLength=max;
    if(multiline)input.rows=5;
    return input;
  }
  function workflow(existing){
    const before=store.read();
    if(existing && !before.some(row=>row.id===existing.id && row.prompt===existing.prompt && row.name===existing.name && row.skill===existing.skill))return workspaceAlert('This workflow changed. Reopen it to edit the latest version.');
    toolDialog(existing?'Edit workflow':'New workflow',existing?'Save changes':'Create workflow',form=>{
      const name=textField(form,'Name',existing?.name,120);
      const prompt=textField(form,'Scout prompt',existing?.prompt,4000,true);
      const skill=field('Skill','select','',form);
      skill.add(new Option('No skill',''));
      for(const item of scoutSkills())skill.add(new Option(item.name,item.id));
      skill.value=existing?.skill || '';
      return ()=>({id:existing?.id || crypto.randomUUID(),name:name.value.trim(),prompt:prompt.value.trim(),skill:skill.value});
    },item=>{
      if(!item.name || !item.prompt)throw Error('Enter a name and a prompt.');
      if(!store.saveChanges(before,existing?before.map(row=>row.id===item.id?item:row):[...before,item]))return false;
      workspaceTools.go();
    });
  }
  async function run(item){
    const skill=item.skill && scoutSkills().find(s=>s.id===item.skill);
    if(item.skill && !skill)return workspaceAlert('This skill was removed. Edit the workflow before running it.');
    if(!await workspaceConfirm(['Run “'+item.name+'” in a new Scout chat?',item.prompt,skill && 'Skill · '+skill.name].filter(Boolean).join('\n\n'),'Run workflow'))return;
    openScoutHome();
    if(skill)selectChatSkill(assistantThreadId,skill.id,true);
    $('assistant-prompt').value=item.prompt;
    await sendAssistantMessage(item.prompt);
  }
  function skillEditor(existing){
    toolDialog(existing?'Edit skill':'New skill',existing?'Save changes':'Create skill',form=>{
      const name=textField(form,'Name',existing?.name,80);
      const text=textField(form,'Instructions',existing?.instructions,4000,true);
      return ()=>[name.value.trim(),text.value.trim()];
    },([name,text])=>{
      saveScoutSkill(existing,name,text);
      workspaceTools.go('skills');
    });
  }
  function triggerEditor(existing){
    toolDialog(existing?'Edit trigger':'New trigger',existing?'Save changes':'Create trigger',form=>{
      const text=textField(form,'Reminder',existing?.message,140);
      const when=field('Trigger','select','',form);
      when.add(new Option('Daily','daily'));
      when.add(new Option('When Briq opens','startup'));
      when.value=existing?.trigger || 'daily';
      const time=field('Local time','input',existing?.time || '09:00',form);
      time.type='time';
      when.onchange=()=>{time.parentElement.hidden=when.value!=='daily';time.required=when.value==='daily';};
      when.onchange();
      form.append(element('p','Reminders run on this device while Briq is open.'));
      return ()=>[text.value.trim(),when.value,time.value];
    },values=>{
      briqPreferences.saveRule(existing,...values);
      workspaceTools.go('triggers');
    });
  }
  function memoryEditor(){
    toolDialog('New memory','Save memory',form=>{
      const text=textField(form,'Memory','',500,true);
      form.append(element('p','Scout uses this across chats when memory is enabled.'));
      return ()=>text.value.trim();
    },text=>{
      const rows=scoutMemories();
      if(!text || rows.length>=100)throw Error('Enter a memory and keep up to 100 entries.');
      if(rows.some(r=>r.text===text && !r.project))throw Error('This memory is already saved.');
      workspaceStorage.setItem(scoutMemoryKey,JSON.stringify([...rows,{text,project:null,at:Date.now()}]));
      workspaceTools.go('memory');
    });
  }
  function render(page,section){
    const {heading,empty,action,toolRow}=workspaceTools;
    const [,title,icon]=sections.find(([key])=>key===section);
    const create=choices.find(row=>row[3]===section);
    const controls=create?[action('New '+create[0].toLowerCase(),create[2],'plus')]:[];
    const enabled=workspacePreference('assistantMemory')==='true';
    if(section==='memory')controls.push(action(enabled?'Disable memory':'Enable memory',()=>{
      setWorkspacePreference('assistantMemory',String(!enabled));
      change('synchronous.assistantMemory');
    },'brain'));
    heading(page,title,...controls);
    const hint=text=>page.append(element('p',text,'tool-domain'));
    const list=element('div','','tool-rows');
    const row=(...args)=>toolRow(list,icon,...args);
    let description;
    if(section==='agents'){
      workspaceTools.toolRow(list,'scout','Scout','Briq’s workspace assistant',()=>openScoutHome());
    }else if(!section){
      description='Save a prompt to run in a new Scout chat.';
      const items=store.read();
      for(const item of items){
        row(item.name,item.prompt,()=>workflow(item),action('Run',()=>run(item),'play'),action('Delete',async()=>{
          if(await workspaceConfirm('Delete workflow “'+item.name+'”?','Delete'))store.saveChanges(items,items.filter(r=>r.id!==item.id));
        },'trash'));
      }
    }else if(section==='skills'){
      description='Save instructions to reuse in Scout chats and workflows.';
      for(const item of scoutSkills()){
        row(item.name,item.instructions,()=>skillEditor(item),action('Edit',()=>skillEditor(item),'edit'),action('Delete',async()=>{
          if(!await workspaceConfirm('Delete “'+item.name+'” from your skills and chats?','Delete skill'))return;
          workspaceStorage.setItem(scoutSkillsKey,JSON.stringify(scoutSkills().filter(r=>r.id!==item.id)));
          refreshAssistantContext();
          change(scoutSkillsKey);
        },'trash'));
      }
    }else if(section==='triggers'){
      description='Create a daily reminder or show one when Briq opens.';
      if(briqPreferences.get('reminders')===false)hint('Reminders are off in Settings → Notifications.');
      for(const rule of briqPreferences.get('rules') || []){
        row(rule.message,(rule.trigger==='daily'?'Daily · '+rule.time:'When Briq opens')+(rule.enabled?'':' · Paused'),
          ()=>triggerEditor(rule),action(rule.enabled?'Pause':'Resume',()=>briqPreferences.changeRule(rule.id)),
          action('Remove',()=>briqPreferences.changeRule(rule.id,true),'trash'));
      }
    }else if(section==='memory'){
      description='Save details that Scout can use in future chats.';
      if(!enabled)hint('Memory is off. Saved memories will stay here until you enable it or remove them.');
      for(const item of scoutMemories()){
        const label=item.project?scoutStoredFile(item.project)?.name || 'Folder':'All chats';
        const entry=row(item.text,label,null,action('Forget',async()=>{
          if(!await workspaceConfirm('Forget “'+item.text+'”?','Forget'))return;
          const keep=scoutMemories().filter(r=>r.at!==item.at || r.project!==item.project || r.text!==item.text);
          workspaceStorage.setItem(scoutMemoryKey,JSON.stringify(keep));
          change(scoutMemoryKey);
        },'trash'));
        entry.classList.add('agent-memory');
      }
    }else{
      const active=section==='active-runs';
      description=active?'Scout requests and background tasks appear here while running.':'Scout replies appear here with links to their chats.';
      const threads=new Map(files.filter(f=>f.assistantChat && !f.trash).map(f=>[f.id,f]));
      const entries=[];
      if(active){
        const requests=contexts().flatMap(owner=>owner.liveScoutRequests?.() || []);
        for(const job of [...scoutPending(),...requests]){
          const thread=threads.get(job.thread);
          if(!thread || entries.some(e=>e.id===job.thread && e.message===job.promptId))continue;
          const prompt=thread.content.find(m=>m.id===job.promptId);
          entries.push({id:thread.id,message:job.promptId,label:thread.name,at:prompt?.at || job.at,
            status:job.live?'Taking notes':job.id?'Background task':'Running'});
        }
      }else{
        for(const thread of threads.values()){
          for(const m of thread.content){
            if(m.role==='assistant')entries.push({id:thread.id,message:m.id,label:thread.name,at:m.at || thread.updated,
              status:m.retryable?'Needs attention':m.scoutJob?'Background reply':'Scout reply'});
          }
        }
      }
      for(const entry of entries.sort((a,b)=>b.at-a.at).slice(0,100)){
        row(entry.label,entry.status+' · '+stamp(entry.at),()=>{
          openScoutHome(entry.id);
          if(entry.message)scoutFocusReceipt(entry.id,entry.message);
        });
      }
    }
    if(!list.childElementCount && !section)list.append(emptyPanel('workflow','No workflows yet','Create a workflow to run a saved prompt in Scout.'));
    else if(!list.childElementCount && section==='skills')list.append(emptyPanel('skill','No skills yet','Add a skill to use it in your workspace.'));
    else if(!list.childElementCount)empty(list,icon,section==='memory'?'No saved memories':'No '+title.toLowerCase(),description);
    page.append(list);
  }
  return {tool,render,observes,runsChanged};
})();

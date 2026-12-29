// App pages share the shell's navigation, dialogs and account storage.
function toolRecords(name){
  const key='synchronous.'+name+'.v1';
  const read=()=>{
    const rows=JSON.parse(workspaceStorage.getItem(key) || '[]');
    if(!Array.isArray(rows))throw Error('Could not read the saved records.');
    return rows;
  };
  function saveChanges(before,after){
    const merged=persistRecords(key,before,after);
    if(!merged)return false;
    window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:key}));
    return true;
  }
  return {key,read,saveChanges};
}

function toolDialog(title,submitLabel,build,commit){
  const dialog=$('file-action-dialog'),form=element('form');
  $('file-action-title').textContent=title;
  const read=build(form);
  const status=element('p');
  status.setAttribute('role','status');
  const actions=element('div','','dialog-actions');
  const submit=element('button',submitLabel,'primary');
  actions.append(button('Cancel',()=>dialog.close()),submit);
  form.append(status,actions);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    try{if(await commit(read())!==false)dialog.close();}
    catch(error){status.textContent=error.message;}
    finally{submit.disabled=false;}
  };
  $('file-action-body').replaceChildren(form);
  if(!dialog.open)dialog.showModal();
  form.querySelector('input,select,textarea')?.focus();
}

function toolChecklist(form,title,items,selected=[]){
  const group=element('fieldset','','tool-checklist');
  group.append(element('legend',title));
  const ids=new Set(selected);
  for(const item of items){
    const input=element('input'),label=element('label');
    input.type='checkbox';
    input.value=item.id;
    input.checked=ids.has(item.id);
    label.append(input,element('span',item.name));
    group.append(label);
  }
  form.append(group);
  return ()=>Array.from(group.querySelectorAll(':checked'),input=>input.value);
}

// The beta workspace accepts only synchronous.* keys. Keep the existing
// per-message keys for local workspaces and group them in one beta record.
const mailTagStorage=window.betaStore?(()=>{
  const key='synchronous.mailTags';
  let raw,values;
  function read(){
    const current=workspaceStorage.getItem(key);
    if(current!==raw){
      values=JSON.parse(current || '{}');
      raw=current;
    }
    return values;
  }
  function write(name,value){
    const data=read();
    if(value===null)delete data[name];
    else data[name]=value;
    raw=undefined;
    workspaceStorage.setItem(key,JSON.stringify(data));
  }
  return {
    getItem:name=>read()[name] ?? null,keys:()=>Object.keys(read()),
    setItem:write,removeItem:name=>write(name,null)
  };
})():workspaceStorage;

// Like manual Mail tags, criteria belong to the current Briq user. Only the
// matching tag names are saved against a message. Mail content stays in memory.
const mailTagCriteria=(()=>{
  const prefix='briq.mail.tagCriteria.';
  const fields={sender:'Sender',subject:'Subject',topic:'Topic',recipient:'Recipient'};
  const operators={contains:'contains',equals:'is',starts:'starts with',ends:'ends with',excludes:'does not contain'};
  const placeholders={sender:'Name or email address',subject:'Subject text',topic:'Keyword or phrase',recipient:'Email address'};
  const maxConditions=12;
  function read(name){
    const raw=mailTagStorage.getItem(prefix+name);
    if(!raw)return null;
    try{
      const rule=JSON.parse(raw);
      if(!rule?.id || !Number.isFinite(rule.since) || !['all','any'].includes(rule.match) ||
        !Array.isArray(rule.conditions) || !rule.conditions.length || rule.conditions.length>maxConditions ||
        !rule.conditions.every(c=>c && Object.hasOwn(fields,c.field) && Object.hasOwn(operators,c.operator) &&
          typeof c.value==='string' && c.value.trim()))return null;
      return rule;
    }catch{return null;}
  }
  function rules(){
    return readMailTags().map(name=>({name,rule:read(name)})).filter(entry=>entry.rule);
  }
  function move(original,name){
    const saved=mailTagStorage.getItem(prefix+original);
    if(saved && name)mailTagStorage.setItem(prefix+name,saved);
    mailTagStorage.removeItem(prefix+original);
  }

  const normalize=text=>String(text || '').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  function addresses(raw){
    // Keep both parts of "Display Name <address>" available for exact matches.
    return (String(raw || '').match(/(?:"(?:\\.|[^"\\])*"|[^,"]+)+/g) || []).flatMap(value=>{
      const parts=value.trim().match(/^([^<]*)<([^<>]+)>$/);
      return parts?[parts[1].trim().replace(/^"|"$/g,''),parts[2]]:[value];
    });
  }
  function matches(item,rule){
    const test=({field,operator,value})=>{
      const values=field==='sender'?[item.fromName,...addresses(item.from)]:
        field==='recipient'?addresses(item.to):field==='subject'?[item.subject]:[item.subject,item.preview];
      const target=normalize(value);
      const found=values.map(normalize).filter(Boolean).some(text=>{
        if(operator==='equals')return text===target;
        if(operator==='starts')return text.startsWith(target);
        if(operator==='ends')return text.endsWith(target);
        return text.includes(target);
      });
      return operator==='excludes'?!found:found;
    };
    return rule.match==='all'?rule.conditions.every(test):rule.conditions.some(test);
  }

  // Refreshing a page must not reapply a tag that someone explicitly removed.
  // The rule ID survives a rename, but a new tag with the same name is distinct.
  const exceptions=(account,id)=>'briq.mail.tagExceptions.'+JSON.stringify([mailBoxKey(account),id]);
  function removed(account,id,name){
    const rule=read(name);
    if(!rule)return;
    const key=exceptions(account,id);
    const blocked=JSON.parse(mailTagStorage.getItem(key) || '[]');
    if(!blocked.includes(rule.id))mailTagStorage.setItem(key,JSON.stringify([...blocked,rule.id]));
  }
  function apply(account,items){
    const active=rules();
    if(!active.length)return;
    for(const item of items){
      const received=Date.parse(item.date);
      if(item.draftId || !Number.isFinite(received))continue;
      const names=active.filter(({rule})=>received>rule.since && matches(item,rule));
      if(!names.length)continue;
      const blocked=JSON.parse(mailTagStorage.getItem(exceptions(account,item.id)) || '[]');
      const tags=messageTags(account,item.id);
      const existing=tags.read();
      const added=names.filter(({name,rule})=>!blocked.includes(rule.id) && !existing.includes(name));
      if(!added.length)continue;
      for(const {name} of added)tags.set(name,true);
      notify({account,item,names:added.map(entry=>entry.name)});
    }
  }

  // Run on Mail's existing activity refresh, including when another view is
  // open. Walk back to the last completed scan so a long absence is covered.
  async function scan(account,box,since){
    const key='briq.mail.tagCheckpoint.'+mailBoxKey(account);
    const last=Number(mailTagStorage.getItem(key)) || 0;
    const cutoff=Math.max(since,last-60000);
    let newest=last,cursor='';
    const visited=new Set();
    do{
      if(visited.has(cursor))return;
      visited.add(cursor);
      const page=await mailPage(account,'inbox','',cursor,{tagScan:true});
      if(mailSession.boxes.get(mailBoxKey(account))!==box)return;
      const dates=page.items.map(item=>Date.parse(item.date)).filter(Number.isFinite);
      newest=Math.max(newest,...dates);
      if(dates.length && Math.min(...dates)<=cutoff)break;
      cursor=page.next;
    }while(cursor);
    if(newest>last)mailTagStorage.setItem(key,String(Math.min(newest,Date.now())));
  }
  function sync(accounts,force=false){
    if(!accounts.length)return;
    let active;
    try{active=rules();}catch{return;} // Still refresh unread counts if storage is unavailable.
    if(!active.length)return;
    const since=Math.min(...active.map(({rule})=>rule.since));
    for(const account of accounts){
      const box=mailBoxCache(account);
      if(box.tagScan || (!force && Date.now()-box.tagChecked<30000))continue;
      box.tagScan=scan(account,box,since)
        .then(()=>{box.tagChecked=Date.now()})
        .catch(()=>{/* Leave the checkpoint unchanged and retry at the next refresh. */})
        .finally(()=>{delete box.tagScan});
    }
  }

  // Activity refresh runs in the host, but the open inbox can be a workspace tab.
  function notify(change){
    if(mailSession.tagUpdates){
      if(change)mailSession.tagUpdates.push(change);
      return;
    }
    const host=window.briqMailSession===mailSession?window:parent;
    mailSession.tagUpdates=change?[change]:[];
    host.requestAnimationFrame(()=>{
      const detail=mailSession.tagUpdates;
      delete mailSession.tagUpdates;
      const frames=host.document.querySelectorAll('iframe.live-tab-body');
      for(const doc of [host.document,...Array.from(frames,frame=>frame.contentDocument)]){
        doc?.querySelectorAll('.mail-tags-list,.comm-mail-list').forEach(list=>
          list.dispatchEvent(new CustomEvent('mail-criteria-applied',{detail})));
      }
    });
  }
  window.addEventListener('storage',event=>{
    if(event.key==='synchronous.mailTags' || event.key?.startsWith('briq.mail.messageTags.') || event.key?.startsWith(prefix))notify();
  });

  function open(name){
    const original=read(name);
    const {body,dialog}=mailDialog('Criteria');
    body.classList.add('mail-tag-sheet','mail-criteria');
    const form=element('form'),tag=element('strong',name,'mail-rule-tag');
    showMailTagColor(tag,name);
    const intro=element('div','','mail-rule-intro');
    intro.append(tag,element('p','Automatically tag new email in your connected inboxes.'));
    const match=accountSelect('Match conditions',{all:'All conditions',any:'Any condition'},original?.match || 'all',()=>{});
    const label=element('label','Match','mail-rule-match');
    label.append(match);
    const rows=element('div','','mail-rule-rows');
    const hint=element('p','','mail-rule-hint');
    hint.setAttribute('role','status');
    const add=button('Add condition',()=>append().focus(),'mail-rule-add');
    add.prepend(outlineIcon('plus'));
    const save=element('button','Save criteria','primary');
    const actions=element('div','','actions');
    actions.append(button('Cancel',()=>dialog.close()),save);
    const controls=[];
    function update(){
      const empty=!controls.length;
      rows.hidden=empty;
      label.hidden=controls.length<2;
      add.disabled=controls.length>=maxConditions;
      save.textContent=empty && original?'Remove criteria':'Save criteria';
      save.disabled=empty?!original:controls.some(c=>!c.input.value.trim());
      hint.textContent=empty && original?'This stops automatic tagging. Existing tags will stay on your emails.':
        controls.some(c=>c.field.value==='topic')?'Topic checks the subject and message preview.':'';
      hint.hidden=!hint.textContent;
      controls.forEach(({field,operator,input,remove},index)=>{
        field.ariaLabel='Field '+(index+1);
        operator.ariaLabel='Comparison '+(index+1);
        input.ariaLabel='Value '+(index+1);
        remove.ariaLabel='Remove condition '+(index+1);
      });
    }
    function append(condition={}){
      const row=element('div','','mail-rule-row');
      const input=element('input');
      input.type='text';
      input.maxLength=240;
      input.autocomplete='off';
      input.value=condition.value || '';
      input.oninput=update;
      const field=accountSelect('Field',fields,condition.field || 'sender',key=>{
        input.placeholder=placeholders[key];
        update();
      });
      input.placeholder=placeholders[field.value];
      const operator=accountSelect('Comparison',operators,condition.operator || 'contains',()=>{});
      const remove=button('',()=>{
        const index=controls.indexOf(entry);
        controls.splice(index,1);
        row.remove();
        update();
        (controls[index]?.field || controls.at(-1)?.field || add).focus();
      },'mail-rule-remove');
      remove.title='Remove condition';
      remove.append(outlineIcon('close'));
      const entry={field,operator,input,remove};
      controls.push(entry);
      row.append(field,operator,input,remove);
      rows.append(row);
      update();
      return field;
    }
    form.append(intro,label,rows,hint,add,actions);
    body.append(form);
    for(const condition of original?.conditions || [{}])append(condition);
    form.onsubmit=event=>{
      event.preventDefault();
      if(save.disabled)return;
      const conditions=controls.map(({field,operator,input})=>({field:field.value,operator:operator.value,value:input.value.trim()}));
      const mode=conditions.length===1?'all':match.value;
      try{
        if(!readMailTags().includes(name) || JSON.stringify(original)!==JSON.stringify(read(name))){
          hint.textContent='This tag changed elsewhere. Reopen Criteria to see the latest settings.';
          hint.hidden=false;
          return;
        }
        if(!conditions.length)mailTagStorage.removeItem(prefix+name);
        else if(original?.match!==mode || JSON.stringify(original.conditions)!==JSON.stringify(conditions)){
          mailTagStorage.setItem(prefix+name,JSON.stringify({id:crypto.randomUUID(),since:Date.now(),match:mode,conditions}));
        }
      }catch{
        hint.textContent='Couldn’t save criteria. Check your workspace storage and try again.';
        hint.hidden=false;
        return;
      }
      dialog.close();
      notify();
    };
    controls[0].input.focus();
  }

  return {open,read,move,apply,removed,sync};
})();

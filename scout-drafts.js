// Inline drafts use the same editor as approvals, but have no delivery action.
// Labels parsed from prose are display-only, never authorized recipient IDs.
function scoutDraftPreview(source,{prompt='',saveBody}={}){
  const headers=source.match(/^(?:To:[ \t]*([^\n]+)\n)?(?:Subject:[ \t]*([^\n]+)\n)?\s*/i);
  const email=!!headers[2] || /\be-?mail\b/i.test(prompt);
  const target=prompt.match(/\b(?:message|reply|e-?mail|text)\s+(?:to|for)\s+([^,:\n?!]+?)(?=\s+(?:to|saying|asking|that|about|here|in chat|with|and|but|who|on|telling|like)\b|[,:?!\n]|$)/i);
  const recipient=headers[1]?.trim() || target?.[1].trim().replace(/\.$/,'');
  const prefix=(headers[1] || headers[2])?headers[0]:'';
  const body=source.slice(prefix.length);
  const fields=[];
  if(recipient)fields.push({key:'roomId',label:'To',readOnly:true});
  if(headers[2])fields.push({key:'subject',label:'Subject',readOnly:true});
  fields.push({key:'body',label:'Message',kind:'body',limit:Math.max(12000,body.length)});
  const {pane,read}=scoutDraftPane({
    title:email?'Email draft':'Message draft',fields,
    values:{roomId:recipient,subject:headers[2],body},
    summary:()=>'',validate:values=>{
      if(!values.body.trim())throw Error('Enter a message.');
      return values;
    },
    onDone:values=>{
      const next=prefix+values.body;
      saveBody?.(source,next);
      source=next;
    }
  },()=>{});
  const copy=button('Copy',async()=>{
    const values=read();
    if(!values)return;
    try{await navigator.clipboard.writeText(prefix+values.body);copy.textContent='Copied';}
    catch{copy.textContent='Select text to copy';}
    setTimeout(()=>copy.textContent='Copy',1800);
  });
  copy.setAttribute('aria-label','Copy draft');
  pane.querySelector('.scout-draft-header-actions').prepend(copy);
  return pane;
}

function scoutDraftPane(draft,onChange){
  let values={...draft.values},editing=false;
  const pane=element('section','','scout-draft-pane');
  const header=element('header','','scout-draft-header');
  const title=element('strong',draft.title);
  const edit=button('Edit',()=>show(true));
  const cancel=button('Cancel edit',()=>show(false));
  const done=button('Done',()=>{
    const next=read();
    if(!next)return;
    try{draft.onDone?.(next);}
    catch(problem){error.textContent=problem.message;return;}
    values={...values,...next};
    show(false);
  });
  const headerActions=element('div',null,'scout-draft-header-actions');
  headerActions.append(edit,cancel,done);
  header.append(title,headerActions);
  const fields=element('div','','scout-draft-fields');
  const error=element('p','','scout-draft-error');
  error.setAttribute('role','alert');
  pane.append(header,fields,error);
  const inputs=new Map();
  const fieldText=(field,value)=>field.options?.find(option=>option.value===value)?.label ?? value;
  function current(){
    if(!editing)return values;
    return {...values,...Object.fromEntries([...inputs].map(([key,input])=>[key,input.value]))};
  }
  function show(active){
    const wasEditing=editing;
    editing=active;
    edit.hidden=active;
    cancel.hidden=done.hidden=!active;
    inputs.clear();
    error.textContent='';
    for(const node of [...fields.children])node.remove();
    for(const field of draft.fields){
      const {key,label,kind,options,limit}=field;
      const editable=active && !field.readOnly;
      const body=kind==='body';
      const row=element(editable?'label':'div',null,body?'scout-draft-body':'scout-draft-row');
      const value=values[key] ?? '';
      if((kind==='files' && !value.length) || (body && !editable && !value && values.files?.length))continue;
      const caption=element('span',label,body?'scout-draft-body-label':'scout-draft-field-label');
      row.append(caption);
      let target=row;
      if(key==='roomId'){
        target=element('div','','scout-draft-recipient');
        const avatar=element('span',taskAssigneeInitials(fieldText(field,value)),'scout-recipient-avatar');
        avatar.setAttribute('aria-hidden','true');
        target.append(avatar);
        target.onchange=event=>{avatar.textContent=taskAssigneeInitials(fieldText(field,event.target.value));};
        row.append(target);
      }
      if(kind==='files'){
        const list=element('div','','scout-draft-attachments');
        for(const file of value){
          const line=element('div');
          line.append(scoutAttachmentViews.fileChip({name:file.name,load:()=>{file.check();return file.export();}}));
          list.append(line);
        }
        target.append(list);
      }else if(editable){
        const input=element(options?'select':body?'textarea':'input');
        input.setAttribute('aria-label',label);
        if(options)input.append(...options.map(option=>new Option(option.label,option.value)));
        else if(limit)input.maxLength=limit;
        if(body)input.rows=4;
        input.value=value;
        input.addEventListener('input',()=>{
          error.textContent='';
          onChange(draft.summary(current()));
        });
        target.append(input);
        inputs.set(key,input);
      }else target.append(element('div',fieldText(field,value) || '—','scout-draft-value'));
      fields.append(row);
    }
    onChange(draft.summary(values));
    if(active)(inputs.get('body') || inputs.values().next().value)?.focus();
    else if(wasEditing)edit.focus();
  }
  function read(){
    try{return draft.validate(current());}
    catch(problem){
      if(!editing)show(true);
      error.textContent=problem.message;
      return null;
    }
  }
  // Directions can replace the preview. Only the existing approval path can send it.
  async function revise(direction,request,signal){
    const next={...current()};
    const changeTo=/^(?:change (?:the )?(?:recipient|conversation) to|address (?:it|this) to)\s+(.+)$/i.exec(direction);
    const replace=/^(?:replace (?:it|the message|the text) with|(?:make|change) (?:it|the message) (?:say|read)|say instead)[:\s]+([\s\S]+)$/i.exec(direction);
    const attach=/^(?:please )?(attach|add (?:the )?file|replace (?:the )?attachments? with)\s+(?:the )?(.+?)\s*[.!]?$/i.exec(direction);
    if(attach && draft.pick){
      const added=draft.pick(attach[2],direction);
      const files=attach[1].toLowerCase().startsWith('replace')?added:[...next.files,...added];
      next.files=[...new Map(files.map(file=>[file.id,file])).values()];
    }else if(draft.pick && /^(?:remove|drop) (?:the |all )?(?:attachments?|files?)[.!]?$/i.test(direction)){
      next.files=[];
    }else if(next.files?.length && /^(?:(?:send )?(?:just|only) (?:the )?(?:attachments?|files?|deck)|remove (?:the )?(?:text|message))[.!]?$/i.test(direction)){
      next.body='';
    }else if(changeTo){
      const options=draft.fields.find(field=>field.key==='roomId').options;
      const matches=options.filter(option=>option.label.toLowerCase()===changeTo[1].trim().toLowerCase());
      if(matches.length!==1)throw Error('Choose the recipient from Edit before sending.');
      next.roomId=matches[0].value;
    }else if(replace){
      next.body=replace[1].trim().replace(/^["“]([\s\S]*)["”]$/,'$1');
    }else{
      const response=await fetch(scoutEndpoint(),{
        method:'POST',headers:{'Content-Type':'application/json'},
        signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),
        body:JSON.stringify({model:request.model,reasoningEffort:request.reasoningEffort,
          reviseMessage:true,allowActions:false,
          context:JSON.stringify({draft:next.body,recipient:draft.summary(next)}),
          messages:[{role:'user',content:direction}]})
      });
      const result=await response.json();
      if(!response.ok || !result.text?.trim())throw Error('Could not revise this message. Try again or use Edit.');
      next.body=result.text.trim();
    }
    signal.throwIfAborted();
    values={...next,...draft.validate(next)};
    show(false);
  }
  show(false);
  return {pane,read,revise};
}

function scoutMessageDraft(roomId,body,rooms,files=[],pick){
  const names=[...rooms.entries()].map(([value,room])=>({value,label:room.name || 'Conversation'}));
  const options=names.map(option=>{
    const matches=names.filter(room=>room.label===option.label);
    return matches.length>1?{...option,label:option.label+' · '+(matches.indexOf(option)+1)}:option;
  });
  const values={roomId,body,files};
  return {
    title:'Message draft',values,pick,
    fields:[{key:'roomId',label:'To',options},{key:'files',label:'Files',kind:'files',readOnly:true},
      {key:'body',label:'Message',kind:'body',limit:4000}],
    summary:values=>'Send to '+(options.find(option=>option.value===values.roomId)?.label || 'this conversation'),
    validate:values=>{
      if(!rooms.has(values.roomId))throw Error('Choose a conversation from the list.');
      const message=values.body.trim();
      if((!message && !values.files.length) || message.length>4000)throw Error('Attach a file or enter a message of up to 4,000 characters.');
      if(values.files.length>8)throw Error('Choose up to eight files.');
      return {roomId:values.roomId,body:message,files:values.files};
    }
  };
}

function scoutEmailDraft({to='',subject='',body='',sender='',senderOptions=null,files=[],send=false,connected=false}){
  const values={to,subject,body,sender,files};
  const fields=[
    ...(senderOptions?[{key:'sender',label:'From',options:[{value:'',label:'Choose a mailbox'},...senderOptions]}]:
      sender?[{key:'sender',label:'From',readOnly:true}]:[]),
    {key:'to',label:'To',limit:connected?undefined:300},
    {key:'subject',label:'Subject',limit:connected?998:300},
    {key:'body',label:'Message',kind:'body',limit:12000},
    ...(files.length?[{key:'files',label:'Files',kind:'files',readOnly:true}]:[])
  ];
  return {
    title:send?'Email preview':'Email draft',values,fields,
    summary:values=>send?'Send to '+(values.to.trim() || 'the email recipients'):
      sender?'Save this draft in '+sender:'Save this email draft in Briq',
    validate:values=>{
      if(senderOptions && !senderOptions.some(option=>option.value===values.sender))throw Error('Choose a sender mailbox.');
      const to=values.to.trim();
      const subject=values.subject.trim();
      const recipients=scoutRecipients(to);
      if(recipients.length>100 || (connected && !recipients.length) || (!connected && to.length>300))throw Error('Enter the recipients as a comma-separated list of email addresses.');
      if(!subject || /[\r\n]/.test(subject) || subject.length>(connected?998:300))throw Error('Enter a single-line subject.');
      if(values.body.length>12000 || (connected && !files.length && !values.body.trim()))throw Error('Enter an email message of up to 12,000 characters.');
      return {to:recipients.join(connected?', ':','),subject,body:values.body,recipients,sender:values.sender};
    }
  };
}

function scoutEventDraft({title='',to='',body='',calendar,when,video}){
  const values={title,to,body,calendar,when,video:video?'Included':''};
  const fields=[
    {key:'calendar',label:'Calendar',readOnly:true},{key:'when',label:'When',readOnly:true},
    {key:'title',label:'Title',limit:300},{key:'to',label:'Guests'},
    ...(video?[{key:'video',label:'Video link',readOnly:true}]:[]),
    {key:'body',label:'Description',kind:'body',limit:12000}
  ];
  return {
    title:'Event draft',values,fields,
    summary:values=>values.to.trim()?'Create event and notify guests':'Create this calendar event',
    validate:values=>{
      const title=values.title.trim();
      if(!title || title.length>300)throw Error('Enter an event title of up to 300 characters.');
      const guests=scoutRecipients(values.to);
      if(guests.length>100)throw Error('Enter up to 100 guest email addresses.');
      if(values.body.length>12000)throw Error('Enter an event description of up to 12,000 characters.');
      return {title,guests,description:values.body};
    }
  };
}

function scoutDraftDetail(draft){
  const fields=draft.fields.map(({key,label,options})=>{
    const value=draft.values[key] ?? '';
    if(key==='files')return value.length?label+': '+value.map(file=>file.name).join(', '):'';
    return label+': '+(options?.find(option=>option.value===value)?.label ?? value);
  });
  return [draft.summary(draft.values),...fields.filter(Boolean)].join('\n');
}

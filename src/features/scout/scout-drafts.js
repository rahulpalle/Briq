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
  const {pane}=scoutDraftPane({
    title:email?'Email draft':'Message draft',fields,
    values:{roomId:recipient,subject:headers[2],body},
    copyText:values=>prefix+values.body,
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
  return pane;
}

// Recognize the exact changes the draft editor can make without a model.
// Use the same parser for composer routing and for applying the change.
function scoutMessageEdit(direction){
  const text=direction.trim().replace(/^(?:please |(?:can|could|would) (?:you|u) (?:please )?)/i,'');
  const changeTo=/^(?:change (?:the )?(?:recipient|conversation) to|address (?:it|this) to|send (?:it|this|that) to)\s+(.+)$/i.exec(text);
  if(changeTo)return {room:changeTo[1].trim().replace(/(?: instead)?[.!?]*$/i,'')};
  const subject=/^(?:change|set) (?:the )?subject(?: line)? to (.+)$/i.exec(text);
  if(subject)return {subject:subject[1].trim()};
  const replace=/^(?:replace (?:it|the message|the text) with|(?:make|change) (?:it|the message) (?:say|read)|say instead)[:\s]+([\s\S]+)$/i.exec(text);
  if(replace)return {body:replace[1].trim().replace(/^["“]([\s\S]*)["”]$/,'$1')};
  const attach=/^(attach|add (?:the )?file|replace (?:the )?attachments? with)\s+(?:the )?(.+?)\s*[.!]?$/i.exec(text);
  if(attach)return {file:attach[2],replace:/^replace/i.test(attach[1])};
  if(/^(?:remove|drop) (?:the |all )?(?:attachments?|files?)[.!]?$/i.test(text))return {removeFiles:true};
  if(/^(?:(?:send )?(?:just|only) (?:the )?(?:attachments?|files?|deck)|remove (?:the )?(?:text|message))[.!]?$/i.test(text))return {filesOnly:true};
}

// Shared by Scout's approval pane and the fullscreen native Mail editor.
// The revision endpoint has no tools and cannot change a recipient.
async function scoutReviseBody(direction,body,recipient,request,signal){
  const response=await fetch(scoutEndpoint(),{
    method:'POST',headers:{'Content-Type':'application/json'},
    signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),
    body:JSON.stringify({model:request.model,reasoningEffort:request.reasoningEffort,
      reviseMessage:true,allowActions:false,
      context:JSON.stringify({draft:body,recipient}),
      messages:[{role:'user',content:direction}]})
  });
  const result=await response.json();
  if(!response.ok || !result.text?.trim())throw Error('Could not revise this message. Try again or use Edit.');
  return result.text.trim();
}

function scoutDraftPane(draft,onChange){
  let values={...draft.values},editing=false,version=0;
  const pane=element('section','','scout-draft-pane');
  const header=element('header','','scout-draft-header');
  const title=element('strong',draft.title);
  const copy=scoutCopyButton('Copy draft',()=>{
    const next=current();
    if(draft.copyText)return draft.copyText(next) || null;
    const content=next.body || next.files?.map(file=>file.name).join('\n');
    return [next.subject && 'Subject: '+next.subject,content].filter(Boolean).join('\n\n') || null;
  });
  const edit=scoutIconButton('Edit','scoutEdit',()=>show(true));
  const cancel=scoutIconButton('Cancel edit','close',()=>show(false));
  const done=scoutIconButton('Done','checkmark',()=>{
    const next=read();
    if(!next)return;
    try{draft.onDone?.(next);}
    catch(problem){error.textContent=problem.message;return;}
    values={...values,...next};
    show(false);
  });
  const headerActions=element('div',null,'scout-draft-header-actions');
  headerActions.append(copy,edit,cancel,done);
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
    version++;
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
      if(key==='roomId' || kind==='person'){
        target=element('div','','scout-draft-recipient');
        const avatar=element('span','',key==='from'?'scout-sender-avatar':'scout-recipient-avatar');
        if(key==='from' && value==='You')avatar.append(outlineIcon('profile'));
        else avatar.textContent=taskAssigneeInitials(fieldText(field,value));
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
    const edit=scoutMessageEdit(direction);
    if(edit?.subject){
      if(!('subject' in next))throw Error('Only email drafts have a subject.');
      next.subject=edit.subject;
    }else if((edit?.file || edit?.removeFiles) && !draft.pick){
      throw Error('Edit the attachments in chat before sending.');
    }else if(edit?.file && draft.pick){
      const added=draft.pick(edit.file,direction);
      const files=edit.replace?added:[...next.files,...added];
      next.files=[...new Map(files.map(file=>[file.id,file])).values()];
    }else if(edit?.removeFiles && draft.pick){
      next.files=[];
    }else if(edit?.filesOnly && next.files?.length){
      next.body='';
    }else if(edit?.room){
      const options=draft.fields.find(field=>field.key==='roomId')?.options;
      const matches=options?.filter(option=>option.label.toLowerCase()===edit.room.replace(/[.!]$/,'').toLowerCase());
      if(matches?.length===1)next.roomId=matches[0].value;
      else if('subject' in next && /^[^\s@]+@[^\s@]+\.[a-z]+$/i.test(edit.room))next.to=edit.room;
      else throw Error('Choose the recipient from Edit before sending.');
    }else if(edit?.body!=null){
      next.body=edit.body;
    }else{
      next.body=await scoutReviseBody(direction,next.body,draft.summary(next),request,signal);
    }
    signal.throwIfAborted();
    values={...next,...draft.validate(next)};
    show(false);
  }
  show(false);
  // Keep Cancel available in the footer while Scout updates the fields.
  function setRevising(busy){
    header.inert=fields.inert=busy;
  }
  return {pane,read,revise,setRevising,version:()=>version,describe:()=>scoutDraftDetail({...draft,values:current()})};
}

function scoutMessageSender(){
  return workspaceStorage.getItem(displayNameKey)?.trim() || window.briqIdentity?.name?.trim() ||
    window.briqIdentity?.email || window.betaAccount?.email || 'You';
}

function scoutMessageDraft(roomId,body,rooms,files=[],pick){
  const names=[...rooms.entries()].map(([value,room])=>({value,label:room.name || 'Conversation'}));
  const options=names.map(option=>{
    const matches=names.filter(room=>room.label===option.label);
    return matches.length>1?{...option,label:option.label+' · '+(matches.indexOf(option)+1)}:option;
  });
  const values={from:scoutMessageSender(),roomId,body,files};
  return {
    title:'Message draft',values,pick,
    fields:[{key:'roomId',label:'To',options},{key:'from',label:'From',kind:'person',readOnly:true},
      {key:'files',label:'Files',kind:'files',readOnly:true},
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
    {key:'to',label:'To',limit:connected?undefined:300},
    ...(senderOptions?[{key:'sender',label:'From',options:[{value:'',label:'Choose a mailbox'},...senderOptions]}]:
      sender?[{key:'sender',label:'From',readOnly:true}]:[]),
    {key:'subject',label:'Subject',limit:connected?998:300},
    {key:'body',label:'Message',kind:'body',limit:12000},
    ...(files.length?[{key:'files',label:'Files',kind:'files',readOnly:true}]:[])
  ];
  return {
    title:'Email draft',values,fields,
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
    copyText:values=>[values.title,values.when,values.body].filter(Boolean).join('\n'),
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

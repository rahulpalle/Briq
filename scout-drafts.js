function scoutDraftPane(draft,onChange){
  let values={...draft.values},editing=false;
  const pane=element('section','','scout-draft-pane');
  const header=element('header','','scout-draft-header');
  const title=element('strong',draft.title);
  const edit=button('Edit',()=>show(true));
  const cancel=button('Cancel edit',()=>show(false));
  const done=button('Done',()=>{
    const next=read();
    if(next){values={...values,...next};show(false);}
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
      const caption=element('span',label,body?'scout-draft-body-label':'scout-draft-field-label');
      row.append(caption);
      if(editable){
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
        row.append(input);
        inputs.set(key,input);
      }else row.append(element('div',fieldText(field,value) || '—','scout-draft-value'));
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
  show(false);
  return {pane,read};
}

function scoutMessageDraft(roomId,body,rooms){
  const names=[...rooms.entries()].map(([value,room])=>({value,label:room.name || 'Conversation'}));
  const options=names.map(option=>{
    const matches=names.filter(room=>room.label===option.label);
    return matches.length>1?{...option,label:option.label+' · '+(matches.indexOf(option)+1)}:option;
  });
  const values={roomId,body};
  return {
    title:'Message draft',values,
    fields:[{key:'roomId',label:'To',options},{key:'body',label:'Message',kind:'body',limit:4000}],
    summary:values=>'Send to '+(options.find(option=>option.value===values.roomId)?.label || 'this conversation'),
    validate:values=>{
      if(!rooms.has(values.roomId))throw Error('Choose a conversation from the list.');
      const message=values.body.trim();
      if(!message || message.length>4000)throw Error('Enter a message of up to 4,000 characters.');
      return {roomId:values.roomId,body:message};
    }
  };
}

function scoutEmailDraft({to='',subject='',body='',sender='',senderOptions=null,attachment='',send=false,connected=false}){
  const values={to,subject,body,sender,attachment};
  const fields=[
    ...(senderOptions?[{key:'sender',label:'From',options:[{value:'',label:'Choose a mailbox'},...senderOptions]}]:
      sender?[{key:'sender',label:'From',readOnly:true}]:[]),
    {key:'to',label:'To',limit:connected?undefined:300},
    {key:'subject',label:'Subject',limit:connected?998:300},
    {key:'body',label:'Message',kind:'body',limit:12000},
    ...(attachment?[{key:'attachment',label:'Attachment',readOnly:true}]:[])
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
      if(values.body.length>12000 || (connected && !values.body.trim()))throw Error('Enter an email message of up to 12,000 characters.');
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
    return label+': '+(options?.find(option=>option.value===value)?.label ?? value);
  });
  return [draft.summary(draft.values),...fields].join('\n');
}

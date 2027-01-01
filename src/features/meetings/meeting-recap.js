// Build the recap from the same authorized archive as the transcript. Nothing
// goes to a model until the reader submits a question to Ask Scout.
function meetingRecap(record,saved,slots,session){
  const {summary,notes,chat}=slots;
  const transcript=saved.transcriptLines?.length?saved.transcriptLines:parseMeetingTranscript(saved.transcript);
  const messages=saved.chatLines??saved.chat;
  const facts=meetingSummaryFacts(transcript,messages,saved.participants);
  const decisions=facts.Decisions,questions=meetingFollowUps(facts);
  const discussion=facts.Discussion.map(row=>{
    if(!row.supersedes||!/\b(?:that|this) approval\b/i.test(row.text))return row;
    const subject=/^we approved (.+?)[.!]*$/i.exec(row.supersedes)?.[1];
    return {...row,text:subject?'Approval for '+subject+' was withdrawn.':'Approval withdrawn — “'+row.supersedes+'”'};
  });
  const written=saved.notes?.trim();
  const started=saved.startedAt??session.startedAt;
  const groups=Object.entries(facts).filter(([,items])=>items.length);
  for(const node of [summary,notes,chat]){
    node.classList.add('meeting-recap');
    node.replaceChildren();
  }
  function section(parent,title,action){
    const block=element('div','','recap-section');
    const top=element('div','','recap-heading');
    top.append(element('h3',title));
    if(action)top.append(action);
    block.append(top);
    parent.append(block);
    return block;
  }
  function bullets(title,items){
    if(!items.length)return;
    const list=element('ul');
    for(const item of items){
      const line=element('li',item.text);
      line.title=item.label;
      list.append(line);
    }
    section(summary,title).append(list);
  }
  function renderSummary(rows,pending){
    summary.replaceChildren();
    const active=rows.filter(row=>row.task.status!=='Done');
    const overview=decisions.at(-1)||discussion[0]||facts['Action items'][0];
    const lead=overview?.text||written?.split('\n')[0]||questions[0]?.text;
    if(lead){
      const attribution=overview && /^(?:I\b|my\b)/i.test(lead)?overview.label+': ':'';
      section(summary,'Overview').append(element('p',attribution+lead));
    }
    const insights=[...decisions.slice(0,-1).reverse(),...discussion.slice(-6)];
    bullets('Insights',insights.filter(line=>line.text!==lead).slice(0,4));
    if(active.length||pending.length){
      const block=section(summary,'Tasks');
      for(const {task,folder} of active){
        const date=meetingTasks.dateLabel(task);
        const edit=button('',()=>{
          const row=meetingTasks.linkedTasks(record,files).find(r=>r.folder.id===folder.id&&r.task.id===task.id);
          if(row)projectTaskDialog(row.folder,row.task,()=>slots.refreshTasks());
          else slots.refreshTasks();
        },'recap-task');
        edit.append(element('span',task.title),element('small',[task.assignee||'Unassigned',date].filter(Boolean).join(' · ')));
        block.append(edit);
      }
      if(pending.length){
        const count=pending.length;
        const review=button('Review '+count+' Scout suggestion'+(count===1?'':'s'),()=>{
          const tab=slots.review.querySelector('[aria-controls="'+slots.tasks.closest('[role=tabpanel]').id+'"]');
          tab.click();tab.focus();
        },'recap-link');
        block.append(review);
      }
    }
    bullets('Follow-ups',questions.filter(line=>line.text!==lead).slice(-5));
    summary.parentElement.hidden=!summary.childElementCount;
  }

  // The full notes keep attribution and link back to original transcript lines.
  if(written||groups.length){
    notes.parentElement.hidden=false;
    const edit=button('Edit',()=>openMeetingNote(record,record.title,meetingNoteBody({
      notes:saved.notes,entries:transcript,transcript:saved.transcript,chat:messages
    })),'recap-link');
    const head=section(notes,record.title+' notes',edit);
    if(written)head.append(element('p',written));
    const sources=new Map(Array.from(slots.transcript.querySelectorAll('time'),t=>[Date.parse(t.dateTime),t.closest('li')]));
    for(const [title,items] of groups){
      const block=section(notes,title);
      for(const item of items){
        const line=element('div','','recap-fact');
        line.append(element('span',item.label+': '+item.text));
        if(!item.fromChat && Number.isFinite(started)&&sources.has(item.at)){
          const source=sources.get(item.at);
          const jump=button(source.querySelector('time').textContent,()=>{
            const tab=slots.review.querySelector('[aria-controls="'+slots.transcript.closest('[role=tabpanel]').id+'"]');
            tab.click();tab.focus();
            source.scrollIntoView({block:'center'});
            source.querySelector('button.transcript-line')?.click();
          },'recap-link');
          jump.title='Go to transcript';
          line.append(jump);
        }
        block.append(line);
      }
    }
  }
  const rawChat=saved.chat|| (saved.chatLines?.length?meetingTranscriptText(saved.chatLines):'');
  if(rawChat.trim()||written||transcript.length||saved.transcript?.trim()){
    chat.parentElement.hidden=false;
    const ask=button('Ask Scout',()=>{
      form.hidden=!form.hidden;
      ask.setAttribute('aria-expanded',String(!form.hidden));
      if(!form.hidden)input.focus();
    },'recap-ask');
    ask.prepend(element('span','','meeting-task-scout'));
    ask.setAttribute('aria-expanded','false');
    const top=section(chat,'Meeting chat',ask);
    const form=element('form','','recap-form');
    form.hidden=true;
    const input=element('input');
    input.placeholder='Ask about this meeting…';
    input.setAttribute('aria-label','Ask about this meeting');
    const submit=element('button','Ask');
    submit.type='submit';
    const reply=element('p');
    reply.setAttribute('role','status');
    form.append(input,submit,reply);
    form.onsubmit=async event=>{
      event.preventDefault();
      const question=input.value.trim();
      if(!question||submit.disabled)return;
      submit.disabled=true;
      reply.textContent='Thinking…';
      try{
        const text=meetingQuestionContext(question,{
          Summary:summary.innerText,Notes:saved.notes,Chat:rawChat,
          Transcript:saved.transcript||meetingTranscriptText(transcript)
        });
        reply.textContent=await window.answerScoutInline(question,{page:{label:record.title,text}});
      }catch(error){reply.textContent=error.message||'Couldn’t answer. Try again.';}
      finally{submit.disabled=false;}
    };
    top.append(form);
    // Display the full chat log. The filtered chatLines used to extract
    // commitments omits Scout replies and must not replace this log.
    const log=parseMeetingTranscript(rawChat,true);
    if(rawChat.trim()&&(!log.length || !rawChat.startsWith('[')))chat.append(element('pre',rawChat));
    else for(const message of log){
      const block=element('div','','recap-section');
      const header=element('div','','recap-heading');
      const time=element('time',new Date(message.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}));
      time.dateTime=new Date(message.at).toISOString();
      time.title=new Date(message.at).toLocaleString();
      header.append(element('strong',message.name),time);
      block.append(header,element('p',message.text));
      chat.append(block);
    }
  }
  return renderSummary;
}

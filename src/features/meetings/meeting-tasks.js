// Keep the meeting discussion on the device. Suggestions are read-only until Create.
const meetingTasks = (() => {
  const weekdays=['sun','mon','tue','wed','thu','fri','sat'];
  const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
  const normalize=value=>String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const dayKey=date=>[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');

  // Resolve relative dates from the discussion, even when the reader opens months later.
  function deadline(text,at){
    const date=new Date(at);
    const iso=/^\d{4}-\d{2}-\d{2}$/.exec(text);
    if(iso)return dayKey(new Date(iso[0]+'T12:00:00'))===iso[0]?iso[0]:'';
    const absolute=/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/i.exec(text);
    if(absolute){
      const month=months.indexOf(absolute[1].slice(0,3).toLowerCase()),day=Number(absolute[2]);
      let year=Number(absolute[3])||date.getFullYear();
      if(!absolute[3] && (month<date.getMonth() || month===date.getMonth() && day<date.getDate()))year++;
      const result=new Date(year,month,day,12);
      return result.getMonth()===month && result.getDate()===day ? dayKey(result):'';
    }
    if(!Number.isFinite(date.getTime()))return '';
    const when=text.toLowerCase();
    const day=weekdays.indexOf(when.replace(/^(this|next) /,'').slice(0,3));
    const delta=day>=0 ? (day-date.getDay()+7)%7 || (when.startsWith('next ')?7:0) :
      when==='tomorrow'?1:when==='today'?0:Number(/^in (\d+) days?$/.exec(when)?.[1]);
    if(!Number.isFinite(delta))return '';
    date.setDate(date.getDate()+delta);
    return dayKey(date);
  }

  const dueSuffix=/(?:,\s*|\s+)(?:(?:due(?: by)?|by|on|before)\s+)?((?:(?:next|this)\s+)?(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?),?\s+)?(today|tomorrow|in \d{1,3} days?|\d{4}-\d{2}-\d{2}|(?:(?:next|this)\s+)?(?:sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)(?:\s+(?:at|by) \d{1,2}(?::\d\d)?\s*(?:am|pm)?)?$/i;
  function splitDue(text,at){
    const match=dueSuffix.exec(text.replace(/\s+instead(?: of (?:today|tomorrow|\w+day))?$/i,''));
    const due=match && deadline(match[2],at);
    const title=due?text.slice(0,match.index).trim():text;
    return {title:title.charAt(0).toUpperCase()+title.slice(1),due:due||''};
  }

  function suggestions(saved,when){
    const transcript=saved.transcriptLines?.length?saved.transcriptLines:parseMeetingTranscript(saved.transcript);
    const chat=saved.chatLines??parseMeetingTranscript(saved.chat,true);
    const items=new Map();
    const started=saved.startedAt || when;
    const people=new Map();
    for(const person of [...(saved.participants||[]),...transcript,...chat]){
      const name=(typeof person==='string'?person:person?.name)?.trim();
      if(name && !/^scout$/i.test(name))people.set(normalize(name),name);
    }
    function consider(line,speaker,at,notes){
      const text=line.replace(/^\s*[-*•]?\s*/,'').trim();
      if(!text || text.length>360 || text.includes('?') || /@scout\b/i.test(text))return;
      const tagged=/^(?:(?:action(?: item)?|task|to-?do)\s*[:–-]|\[ \])\s*/i.exec(text);
      if(notes && !tagged)return;
      let title=text.slice(tagged?.[0].length || 0).replace(/[.!]+$/,'').trim()
        .replace(/^(?:(?:ok(?:ay)?|yes|sure|actually|so|instead|great|thanks)[,!\s]+)+/i,'');
      let assignee='';
      const withdrawn=/^I (?:won['’]t|will not|can['’]t|cannot|am not going to)\s+(.+)$/i.exec(title);
      if(withdrawn && speaker){
        const key=normalize(speaker)+'|'+normalize(splitDue(withdrawn[1],at).title);
        if((items.get(key)?.at || 0)<=at)items.set(key,{at,withdrawn:true});
        return;
      }
      const claim=/^(.{1,55}?)(?:['’]ll| will|(?: (?:am|is)|['’]m) going to)\s+(.+)$/i.exec(title);
      if(claim){
        assignee=/^i$/i.test(claim[1]) ? speaker : people.get(normalize(claim[1]));
        if(!assignee && !/^we$/i.test(claim[1]))return;
        title=claim[2];
      }else if(tagged){
        const assigned=/^(.{1,55}?)(?:\s*:\s*|\s+to\s+)(.+)$/i.exec(title);
        if(assigned && people.has(normalize(assigned[1]))){
          assignee=people.get(normalize(assigned[1]));
          title=assigned[2];
        }
      }else return;
      if(/^(?:not|never|maybe|probably|try|be|have|need|see|let|think|know|want|say|go|get back to you|do (?:it|that))\b/i.test(title) ||
        /\b(?:if|unless|might|maybe|not sure)\b/i.test(title))return;
      const parsed=splitDue(title,at);
      if(!/\p{L}.*\s+.*[\p{L}\p{N}]/u.test(parsed.title) || parsed.title.length>300)return;
      const key=normalize(parsed.title);
      const id=normalize(assignee)+'|'+key;
      const previous=items.get(id);
      if(!previous || (previous.withdrawn ? at>previous.at : parsed.due && (!previous.due || at>=previous.at))){
        items.set(id,{...parsed,assignee:assignee||'',key,id,at,quote:text});
      }
    }
    for(const entry of [...transcript,...chat]){
      const speaker=entry.name?.trim();
      if(entry.scoutSession || entry.scout || entry.scoutPrompt || entry.type==='caption-interim' || entry.id==='scout' || /^scout$/i.test(speaker))continue;
      for(const line of String(entry.text||'').split(/(?:\r?\n|(?<=[.!?])\s+|;\s+)/)){
        consider(line,speaker,entry.at||started,false);
      }
    }
    for(const note of (saved.notes||'').split('\n'))consider(note,'',started,true);
    return [...items.values()].filter(item=>!item.withdrawn);
  }

  function linkedTasks(record,workspace){
    if(!record.id || record.provider)return [];
    // Older in-call tasks linked their workspace ID only through the saved artifact.
    const targets=new Set();
    const room=meetingRoomId(record.url);
    for(const file of workspace){
      const meta=file.scoutArtifact;
      if(!file.trash && meta?.kind==='task' && meta.targetId &&
        (file.meetingId===record.id || (!file.meetingId && room && meta.room===room)))targets.add(meta.targetId);
    }
    const rows=[];
    for(const folder of workspace){
      if(folder.trash || !isContainer(folder))continue;
      for(const task of folder.tasks||[]){
        if(!task.trash && (task.source?.kind==='record' && task.source.id===record.id ||
          !task.source && targets.has(task.id)))rows.push({folder,task});
      }
    }
    return rows;
  }

  function remaining(candidates,rows){
    const existing=new Set(),owners=new Map();
    for(const {task} of rows){
      if(task.source?.suggestion)existing.add(task.source.suggestion);
      const key=normalize(splitDue(task.title,task.workedAt).title);
      if(!owners.has(key))owners.set(key,new Set());
      owners.get(key).add(normalize(task.assignee));
    }
    return candidates.filter(item=>{
      const taken=owners.get(item.key);
      return !existing.has(item.id) && (!taken || item.assignee && !taken.has('') && !taken.has(normalize(item.assignee)));
    });
  }

  function attach(record,list,onChange){
    const dueLabel=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric'});
    let candidates=[],expanded=false;
    list.classList.add('meeting-task-list');

    function saveFolder(folder,tasks){
      const next={...folder,updated:Date.now(),tasks};
      const updated=files.includes(folder)?files.map(f=>f===folder?next:f):[...files,next];
      return save(updated,{background:true,userInitiated:true});
    }

    function accept(item){
      if(!remaining([item],linkedTasks(record,files)).length)return render();
      // Never infer a shared destination from the last folder the user visited.
      const folder=files.find(f=>f.meetingTaskInbox && f.type==='Folder' && !f.parent && !f.trash) ||
        {...create('Folder','Meeting tasks'),parent:null,meetingTaskInbox:true};
      const task={id:crypto.randomUUID(),title:item.title,description:item.quote,assignee:item.assignee,
        due:item.due,status:'To do',priority:'',fileId:null,workedAt:Date.now(),
        source:{kind:'record',id:record.id,name:record.title,suggestion:item.id}};
      if(saveFolder(folder,[...(folder.tasks||[]),task]))render(task.id);
    }

    function changeStatus(row,done){
      const folder=files.find(f=>f.id===row.folder.id && !f.trash);
      const task=folder?.tasks?.find(t=>t.id===row.task.id && !t.trash);
      if(!task || task.status!==row.task.status)return render();
      const updated={...task,status:done?'Done':'To do',workedAt:Date.now()};
      saveFolder(folder,folder.tasks.map(t=>t===task?updated:t));
      render(task.id);
    }

    function label(node,task){
      const due=task.due && new Date(task.due+'T12:00:00');
      const date=due && Number.isFinite(due.getTime())?dueLabel.format(due):'';
      const meta=[task.assignee||'Unassigned',date].filter(Boolean).join(' · ');
      node.append(element('span',task.title,'meeting-task-title'),element('span',meta,'meeting-task-meta'));
    }

    function taskRow(row){
      const {task}=row;
      const entry=element('div','','meeting-task-row');
      const toggle=element('input','','meeting-task-check');
      toggle.type='checkbox';
      toggle.checked=task.status==='Done';
      toggle.setAttribute('aria-label',(toggle.checked?'Reopen ':'Complete ')+task.title);
      toggle.onchange=()=>changeStatus(row,toggle.checked);
      const edit=button('',()=>{
        const current=linkedTasks(record,files).find(r=>r.task.id===task.id);
        if(!current)return render();
        projectTaskDialog(current.folder,current.task,()=>render(task.id));
      },'meeting-task-name');
      edit.setAttribute('aria-label',task.title);
      label(edit,task);
      entry.append(toggle,edit);
      return entry;
    }

    function render(focusId){
      const rows=linkedTasks(record,files);
      const pending=remaining(candidates,rows);
      list.parentElement.hidden=!rows.length && !pending.length;
      const items=document.createDocumentFragment();
      const completed=element('details','','meeting-task-completed');
      const summary=element('summary','','meeting-task-group');
      completed.open=expanded;
      completed.ontoggle=()=>{expanded=completed.open;};
      completed.append(summary);
      let count=0,focus;
      for(const row of rows){
        const entry=taskRow(row);
        const done=row.task.status==='Done';
        if(done)count++;
        (done?completed:items).append(entry);
        if(focusId===row.task.id)focus=done && !expanded?summary:entry.querySelector('button');
      }
      if(pending.length){
        const heading=element('div','','meeting-task-group');
        heading.append(element('span','','meeting-task-scout'),element('span','Suggested by Scout'));
        items.append(heading);
        for(const item of pending){
          const entry=element('div','','meeting-task-row meeting-task-suggestion');
          const content=element('div','','meeting-task-name');
          label(content,item);
          const add=button('Create',()=>accept(item),'meeting-task-create');
          add.setAttribute('aria-label','Create '+item.title);
          add.title='Create in Meeting tasks';
          entry.append(content,add);
          items.append(entry);
        }
      }
      if(count){
        summary.append(outlineIcon('next'),element('span','Completed ('+count+')'));
        items.append(completed);
      }
      list.replaceChildren(items);
      onChange?.(rows,pending);
      focus?.focus({preventScroll:true});
    }
    render();
    return saved=>{
      if(saved && record.id && !record.provider)candidates=suggestions(saved,record.when);
      render();
    };
  }

  return {attach,suggestions,remaining,linkedTasks};
})();

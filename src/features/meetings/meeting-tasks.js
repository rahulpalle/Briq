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
    const cleaned=text.replace(/\s+instead(?: of (?:today|tomorrow|\w+day))?$/i,'');
    const endOfDay=/\b(?:eod|end of (?:the )?day)\b/i;
    const value=cleaned.replace(/\b(?:eod|end of (?:the )?day)(?: on)?\s+/i,'');
    const match=dueSuffix.exec(value);
    let due=match&&deadline(match[2],at);
    let title=due?value.slice(0,match.index).trim():cleaned;
    let time='';
    if(due){
      const clock=/\b(?:at|by)\s+(\d{1,2})(?::(\d\d))?\s*(am|pm)?$/i.exec(match[0]);
      if(clock){
        const [,h,m='00',ampm]=clock;
        if(+m<60&&(ampm?+h>=1&&+h<=12:+h<24&&clock[2])){
          const hour=ampm?+h%12+(/^pm$/i.test(ampm)?12:0):+h;
          time=String(hour).padStart(2,'0')+':'+m;
        }
      }
      if(/\bbefore\b/i.test(match[0])&&!time){
        const d=new Date(due+'T12:00:00');
        d.setDate(d.getDate()-1);
        due=dayKey(d);
      }
    }
    // Keep a stated range as a range, never guess a day or an hour for it.
    const range=!due&&/\s+(?:by |during )?(next week|this week)$/i.exec(cleaned);
    if(range)title=cleaned.slice(0,range.index);
    return {title:title.charAt(0).toUpperCase()+title.slice(1),due:due||'',time,
      dueHint:range?range[1]:due&&endOfDay.test(cleaned)?'EOD':''};
  }

  const gerunds={submitting:'submit',writing:'write',preparing:'prepare',creating:'create',making:'make',
    scheduling:'schedule',updating:'update',sending:'send',checking:'check',reviewing:'review',
    sharing:'share',calling:'call',revising:'revise',providing:'provide',organizing:'organize',
    booking:'book',presenting:'present',delivering:'deliver',drafting:'draft',contacting:'contact',filing:'file'};
  const completed={sent:'send',shared:'share',wrote:'write',written:'write',submitted:'submit',made:'make',
    prepared:'prepare',created:'create',scheduled:'schedule',updated:'update',called:'call',emailed:'email',
    checked:'check',reviewed:'review',delivered:'deliver',finished:'finish',contacted:'contact',filed:'file',
    booked:'book',drafted:'draft',followed:'follow',completed:'complete',paid:'pay',signed:'sign',posted:'post'};

  function suggestions(saved,when){
    const transcript=saved.transcriptLines?.length?saved.transcriptLines:parseMeetingTranscript(saved.transcript);
    const chat=saved.chatLines??parseMeetingTranscript(saved.chat,true);
    const items=new Map(),people=new Map(),lastBySpeaker=new Map();
    const started=saved.startedAt || when;
    for(const person of [...(saved.participants||[]),...transcript,...chat]){
      const name=(typeof person==='string'?person:person?.name)?.trim();
      if(name && !/^scout$/i.test(name))people.set(normalize(name),name);
    }
    const owner=(subject,speaker)=>/^i$/i.test(subject)?speaker:people.get(normalize(subject));
    const topic=text=>normalize(text).replace(/\b(?:the|an|a)\s+/g,'');
    function consider(line,speaker,at,notes,fromChat){
      const text=line.replace(/^\s*[-*•]?\s*/,'').trim();
      if(!text || text.length>360 || /[?？]|@scout\b/i.test(text))return;
      const tagged=/^(?:(?:action(?: item)?|task|to-?do)\s*[:–-]|\[ \])\s*/i.exec(text);
      if(notes && !tagged)return;
      const correction=/^(?:actually|correction|instead|on second thought)\b|\binstead\b/i.test(text);
      let title=text.slice(tagged?.[0].length || 0).replace(/[.!]+$/,'').trim()
        .replace(/^(?:(?:ok(?:ay)?|yes|sure|actually|correction|so|instead|great|thanks|on second thought)[,:!\s]+)+/i,'');
      if(/\b(?:if|unless|might|maybe|not sure|provided that|assuming|as long as|subject to|depending on|probably|possibly)\b/i.test(title))return;
      const prior=items.get(lastBySpeaker.get(speaker));
      if(prior&&at-prior.at<=120000){
        const change=/^(?:make that|change that to|move that to|i meant)\s+(.+)$/i.exec(title);
        if(change){
          const date=splitDue('Task '+change[1],at);
          if(date.due&&date.title==='Task'){
            if(date.due===dayKey(new Date(at))&&prior.due>date.due&&/^\w+day\b/i.test(change[1]))
              date.due=deadline('next '+change[1].split(' ')[0],at);
            Object.assign(prior,{due:date.due,time:date.time,dueHint:date.dueHint,
              quote:prior.quote+' '+text,at,fromChat,corrected:true});
          }
          return;
        }
        if(/^(?:skip|cancel|forget|scratch|drop) (?:that|it|that task)$/i.test(title)){
          items.delete(prior.id);return;
        }
      }
      const negative=/^(.{1,55}?) (?:won['’]t|will not|can['’]t|cannot|am not going to|no longer (?:need to|have to|will)|will no longer)\s+(.+)$/i.exec(title);
      const done=/^(.{1,55}?)(?:['’]ve| have| has)? (?:already |just )?([a-z]+) (.+)$/i.exec(title);
      const verb=done&&Object.hasOwn(completed,done[2].toLowerCase())&&completed[done[2].toLowerCase()];
      if(negative||verb){
        const who=owner((negative||done)[1],speaker);
        const action=negative?negative[2]:verb+' '+done[3];
        const key=topic(splitDue(action,at).title);
        if(who)for(const item of items.values()){
          if(item.assignee===who&&topic(item.key)===key)items.delete(item.id);
        }
        return;
      }
      let assignee='';
      const claim=/^(.{1,55}?)(?:['’]ll| will| plans? to|(?: (?:am|is)|['’]m) going to| (?:am|is) responsible for| (?:has|have) committed to)\s+(.+)$/i.exec(title);
      const volunteer=/^(?:let me|count on me to)\s+(.+)$/i.exec(title);
      if(claim||volunteer){
        const subject=claim?claim[1]:'I';
        assignee=owner(subject,speaker);
        if(!assignee && !/^we$/i.test(subject))return;
        title=volunteer?volunteer[1]:claim[2];
        if(claim&&/\b(?:responsible for|committed to)\b/i.test(claim[0]))
          title=title.replace(/^[a-z]+ing\b/i,v=>gerunds[v.toLowerCase()]||v);
      }else if(tagged){
        const assigned=/^(.{1,55}?)(?:\s*:\s*|\s+to\s+)(.+)$/i.exec(title);
        if(assigned && people.has(normalize(assigned[1]))){
          assignee=people.get(normalize(assigned[1]));
          title=assigned[2];
        }
      }else return;
      if(/^(?:not|never|no longer|try|be|have|need|see|let|think|know|want|say|go|get back to you|do (?:it|that))\b/i.test(title))return;
      const parsed=splitDue(title,at);
      if(!/\p{L}.*\s+.*[\p{L}\p{N}]/u.test(parsed.title) || parsed.title.length>300)return;
      const key=normalize(parsed.title);
      const id=normalize(assignee)+'|'+key;
      const previous=items.get(id);
      // Only transfer a single matching assignment on an explicit correction.
      if(correction&&assignee&&assignee!==speaker){
        const others=[...items.values()].filter(t=>t.id!==id&&topic(t.key)===topic(key));
        if(others.length===1)items.delete(others[0].id);
      }
      if(!previous || (parsed.due||parsed.dueHint)&&at>=previous.at){
        items.set(id,{...parsed,assignee:assignee||'',key,id,at,quote:text,speaker,fromChat,
          corrected:correction||Boolean(previous&&previous.due!==parsed.due)});
      }
      if(speaker)lastBySpeaker.set(speaker,id);
    }
    for(const entry of meetingDiscussionEntries(transcript,chat)){
      const speaker=entry.name?.trim();
      for(const line of entry.text.split(/(?:\r?\n|(?<=[.!?])\s+|;\s+)/)){
        // Split independently stated promises, never split a list of objects.
        if(/\b(?:if|provided that|unless|assuming|as long as)\b|[?？]/i.test(line))continue;
        for(const part of line.split(/,?\s+(?:and|then|and then)\s+(?=(?:i|we|\p{L}+)(?:['’]ll| will| plan to| am going to)\b)/iu))
          consider(part,speaker,entry.at??started,false,entry.fromChat);
      }
    }
    for(const note of (saved.notes||'').split('\n'))consider(note,'',started,true);
    return [...items.values()];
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
    const existing=new Map(),owners=new Map();
    for(const {task} of rows){
      if(task.source?.suggestion)existing.set(task.source.suggestion,task);
      const key=normalize(splitDue(task.title,task.workedAt).title);
      if(!owners.has(key))owners.set(key,new Set());
      owners.get(key).add(normalize(task.assignee));
    }
    return candidates.flatMap(item=>{
      const task=existing.get(item.id);
      if(task){
        // A changed transcript can propose a correction. Never create a
        // second task, restore completed work or undo edits on a refresh.
        if(item.corrected&&task.status!=='Done'&&item.due&&task.due!==item.due&&
           task.source.suggestedDue!==item.due)return [{...item,reviewId:task.id}];
        return [];
      }
      const taken=owners.get(item.key);
      return !taken||item.assignee&&!taken.has('')&&!taken.has(normalize(item.assignee))?[item]:[];
    });
  }

  const dueLabel=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric'});
  function dateLabel(task){
    const due=task.due&&new Date(task.due+'T12:00:00');
    const date=due&&Number.isFinite(due.getTime())?dueLabel.format(due):'';
    if(task.source&&task.source.suggestedDue!==task.due)return date;
    const time=task.source?.suggestedTime??task.time;
    const hint=task.source?.dueHint??task.dueHint;
    if(!date||!time)return [date,hint].filter(Boolean).join(' ');
    const [hour,min]=time.split(':');
    return date+' · '+(+hour%12||12)+(min==='00'?'':':'+min)+(+hour>=12?' PM':' AM');
  }

  function attach(record,list,onChange){
    let candidates=[],expanded=false;
    list.classList.add('meeting-task-list');

    function saveFolder(folder,tasks){
      const next={...folder,updated:Date.now(),tasks};
      const updated=files.includes(folder)?files.map(f=>f===folder?next:f):[...files,next];
      return save(updated,{background:true,userInitiated:true});
    }

    function accept(item){
      const rows=linkedTasks(record,files);
      const current=remaining([item],rows)[0];
      if(!current)return render();
      if(current.reviewId){
        const row=rows.find(r=>r.task.id===current.reviewId);
        projectTaskDialog(row.folder,row.task,()=>render(row.task.id));
        const field=document.querySelector('#file-action-dialog[open] [aria-label="Due date"]');
        if(field){field.value=current.due;field.focus();}
        return;
      }
      // Never infer a shared destination from the last folder the user visited.
      const folder=files.find(f=>f.meetingTaskInbox && f.type==='Folder' && !f.parent && !f.trash) ||
        {...create('Folder','Meeting tasks'),parent:null,meetingTaskInbox:true};
      const task={id:crypto.randomUUID(),title:item.title,description:item.quote,assignee:item.assignee,
        due:item.due,status:'To do',priority:'',fileId:null,workedAt:Date.now(),
        source:{kind:'record',id:record.id,name:record.title,suggestion:item.id,
          suggestedDue:item.due,suggestedTime:item.time,dueHint:item.dueHint}};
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
      const meta=[task.assignee||'Unassigned',dateLabel(task)].filter(Boolean).join(' · ');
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
          const action=item.reviewId?'Review':'Create';
          const add=button(action,()=>accept(item),'meeting-task-create');
          add.setAttribute('aria-label',action+' '+item.title);
          add.title=item.reviewId?item.quote:'Create in Meeting tasks';
          content.title=item.quote;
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

  return {attach,suggestions,remaining,linkedTasks,dateLabel};
})();

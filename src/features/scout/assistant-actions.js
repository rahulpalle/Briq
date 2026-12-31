// The same allowlist describes model tools and validates their output before any workspace write.
const assistantActionFields = {
  create_folder:['name','destination'],
  create_note:['name','text','destination'], create_file:['fileType','name','destination'], append_note:['file','text'],
  write_file:['fileType','name','destination','text'], open_file:['file'],
  rename:['file','name'], move:['file','destination'], star:['file'], unstar:['file'],
  add_task:['folder','title','assignee','due'], update_task:['folder','title','assignee','due'], set_task_status:['folder','title','status'],
  reschedule_event:['event','start','end'], cancel_event:['event'], meeting_notes:['event','text'],
  schedule_event:['title','start','end'], schedule_meeting:['title','start','end'], draft_email:['to','subject','body']
};
const assistantFileTypes=['Doc','Slide','Sheet','Chart','Form','Drawing','Database','Snippet'];
const optionalActionFields = new Set(['assignee','due','destination','end','to','body','text']);

function validateAssistantActions(actions) {
  if (!Array.isArray(actions) || !actions.length || actions.length>32) throw Error('Use between one and 32 actions in a request.');
  // Larger batches are only for atomic, local creation. Keep the existing
  // ceiling for edits to existing data, calendar reservations and drafts.
  if(actions.length>12 && actions.some(a=>!['create_folder','add_task','create_note','create_file','write_file'].includes(a?.action)))
    throw Error('Use up to twelve actions for mixed edits or meeting and email requests.');
  for (const action of actions) {
    const fields=action && Object.hasOwn(assistantActionFields,action.action) && assistantActionFields[action.action];
    if (!fields || Object.keys(action).some(key=>key!=='action' && !fields.includes(key))) throw Error('Unsupported workspace action.');
    for (const field of fields) {
      const value=action[field];
      if (value===undefined && optionalActionFields.has(field)) continue;
      if (typeof value!=='string' || value.length>(['text','body'].includes(field)?12000:300) ||
          (!value.trim() && !optionalActionFields.has(field))) throw Error('Check the '+field+' for '+action.action.replaceAll('_',' ')+'.');
    }
  }
  return actions;
}

function assistantActionTool() {
  const choices=Object.entries(assistantActionFields).map(([action,fields])=>({
    type:'object',additionalProperties:false,required:['action',...fields],
    properties:{action:{type:'string',enum:[action]},...Object.fromEntries(fields.map(field=>[field,field==='fileType'?{type:'string',enum:assistantFileTypes}:{type:'string'}]))}
  }));
  return {type:'function',name:'run_workspace_actions',strict:true,
    description:'Execute requested workspace work in order, including mixed deliverables. Use write_file to create populated files. Its text field is JSON: a string for Doc or Snippet, an array of [title, body] pairs for Slide, an array of rows of strings or numbers for Sheet and Chart (include headers for Chart), rows without headers for Database (name, To do/In progress/Done, YYYY-MM-DD or empty strings), or an array of question strings for Form. Use create_file for blank files. Use open_file to open a file or folder, including one created earlier in the plan, or use workspace root to open Workspace Home. Refer to exact visible file names or IDs, or names created by earlier actions. Empty destination uses the selected workspace location. Use local ISO dates, To do, In progress or Done for task status, and empty strings for optional fields. Use draft_email here only when the user asks to prepare or save an unsent draft. Use connected_action with send_email when the user asks to send or to review and then send. For existing Briq meetings or events, inspect the calendar first, use the event ID for reschedule_event, cancel_event or meeting_notes. For a meeting just scheduled in the same plan use its exact title.',
    parameters:{type:'object',additionalProperties:false,required:['actions'],properties:{actions:{type:'array',items:{anyOf:choices}}}}};
}

// Normalize only complete, unambiguous phrases. Quoted values are opaque
// tokens until the ordinary action parser restores them and validates the plan.
function scoutCommandPhrases(encoded,strings){
  const polite=/^(?:(?:please|pls|plz|(?:can|could|would) (?:you|u))\s+)+/i;
  const clean=encoded.replace(polite,'').replace(/^i need (?:two|three|four|several|\d+) things(?: for [^.!?\n]+)?[.:]\s+(?=save |create |make |block |draft )/i,'');
  // Work on protected tokens only. A quoted transcript (including newlines)
  // must never become a sequence of instructions.
  let sequence=clean;
  const rows=clean.split(/\r?\n/).map(row=>row.trim()).filter(Boolean);
  if(rows.length>1 && rows.every(row=>/^\d+[.)]\s+/.test(row))){
    sequence=rows.map(row=>row.replace(/^\d+[.)]\s+/,'')).join('\n');
  }else if(rows.length>1 && /\bwith (?:these |the )?tasks:$/i.test(rows[0]) &&
           rows.slice(1).every(row=>/^[-*•]\s+\S/.test(row))){
    const titles=rows.slice(1).map(row=>row.replace(/^[-*•]\s+/,''));
    if(titles.some(title=>!/^\uE000\d+\uE001$/.test(title) && /[\uE000\uE001]/.test(title)))
      throw Error('Use one task title per line.');
    sequence=rows[0]+' '+titles.map(title=>title.includes('\uE000')?title:
      '\uE000'+(strings.push(title)-1)+'\uE001').join(', ');
  }
  const sentences=sequence.replace(/\uE000(\d+)\uE001(?=\s+(?:Create|Make|Block|Give|Save|Draft|Add|Leave|Schedule|Put|Set up|Start)\s)/g,(token,n)=>/[.!?]$/.test(strings[n])?token+'.':token);
  const steps=sentences.split(/(?:[.!?]\s+|[;\n]+\s*|,?\s+(?:and\s+)?then\s+)(?=(?:then )?(?:please )?(?:create|make|block|give|save|draft|add|leave|schedule|put|set up|start|just|append|rename|move|mark|assign|complete|set|reschedule|open|star|unstar)\s)/i);
  // Formatting requests such as "Just the number" can also follow a
  // question. Only interpret later clauses as dependencies of a command.
  if(steps.length>1 && !/^(?:create|make|add|block|save|draft|leave|schedule|put|store|start|append|rename|move|mark|assign|complete|set|reschedule|open|enter|star|unstar|cancel|prepare|write|take|(?:meeting )?notes?)\b/i.test(steps[0].trim().replace(polite,'')))return null;
  const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  const normalizeDate=(_,month,day,year)=>year+'-'+String(months.indexOf(month.slice(0,3).toLowerCase())+1).padStart(2,'0')+'-'+day.padStart(2,'0');
  const date=/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) (\d\d?)(?:st|nd|rd|th)?,? (\d{4})\b/gi;
  const normalized=[];
  let project;
  for(const [i,step] of steps.entries()){
    let line=step.trim().replace(i?/^then /i:polite,'').replace(polite,'').replace(/[.!?]$/,'');
    if(!line)return encoded;
    if(i && /^just (?:a |an )?(?:calendar )?event$/i.test(line) && /^schedule event /i.test(normalized.at(-1)))continue;
    if(/^(?:block|schedule|reschedule|give|add (?:a )?task|set (?:the )?(?:due date|deadline))\b/i.test(line))line=line.replace(date,normalizeDate);
    let m;
    if((m=/^(?:save|put|store) (\uE000\d+\uE001) (?:as|in|into) (?:a )?(?:new )?note (?:called|named|titled) (.+)$/i.exec(line))){
      line='create note '+m[2]+': '+m[1];
    }else if((m=/^(?:save|put|create|make) (?:a )?(?:new )?note (?:called|named|titled) (.+?) (?:containing|saying|that says|with (?:the )?text) (\uE000\d+\uE001)(?: (?:inside|in|under) (a new |the |a )?folder (?:called |named )?(.+))?$/i.exec(line))){
      const newFolder=/^a new $/i.test(m[3] || '');
      if(newFolder)normalized.push('create folder '+m[4]);
      line='create note '+m[1]+': '+m[2];
      if(m[4])line+=newFolder?', then move '+m[1]+' to '+m[4]:' in folder '+m[4];
    }else if((m=/^set up (.+?) as a project (?:and )?(?:put|add) (?:these |the )?(?:\d+ |two |three |four )?(?:items|tasks) (?:on|to) (?:its|the) task list:\s*(.+)$/i.exec(line))){
      line='create project '+m[1]+' with tasks '+m[2];
    }else if((m=/^(?:start|set up|create|make) (?:a )?(?:new )?project (?:called |named )?(\uE000\d+\uE001|[\p{L}\d_-]+(?: +[\p{L}\d_-]+)*)$/iu.exec(line))){
      project=m[1];
      line='create project '+project;
    }else if(project && (m=/^give (.+?) (?:one|a|the) task[,:]? (\uE000\d+\uE001|[\p{L}\d_-]+(?: +[\p{L}\d_-]+)*),? due (today|tomorrow|\d{4}-\d\d-\d\d)$/iu.exec(line))){
      line='add task '+m[2]+' to '+project+' assigned to '+m[1]+' due '+m[3];
    }else if((m=/^block (\d+) (minutes?|mins?|hours?|hrs?)(?: (?:and )?(\d+) (?:minutes?|mins?))?(?: (?:on|in) my calendar)? for (.+?) (?:starting )?at (\d{1,2}(?::\d\d)?\s*(?:am|pm)?) (?:on )?(today|tomorrow|\d{4}-\d\d-\d\d)$/i.exec(line))){
      const hours=/^h/i.test(m[2]);
      const duration=Number(m[1])*(hours?60:1)+Number(m[3] || 0);
      if(!duration || duration>=1440 || (m[3] && !hours))
        throw Error('Choose a positive duration shorter than 24 hours.');
      const clock=assistantClockTime(m[5]);
      const end=assistantBlockEnd(m[6],clock,duration);
      line='schedule event '+m[4]+' '+m[6]+' at '+clock+' to '+end;
    }else if((m=/^block (today|tomorrow|\d{4}-\d\d-\d\d) from (\d{1,2}(?::\d\d)?\s*(?:am|pm)?) (?:to|until) (\d{1,2}(?::\d\d)?\s*(am|pm)?) as (?:an? )?(?:calendar )?(event|meeting) (?:called |named )?(.+)$/i.exec(line))){
      let start=m[2];
      if(m[4] && !/[ap]m/i.test(start)){
        start+=m[4];
        if(assistantClockTime(start)>=assistantClockTime(m[3]))throw Error('Specify AM or PM for both times.');
      }
      line='schedule '+m[5]+' '+m[6]+' '+m[1]+' at '+start+' to '+m[3];
    }else if((m=/^(?:leave|save|prepare|write) (?:an? )?(?:unsent )?(?:email )?draft to (\S+@\S+) (?:titled|about|with subject) (.+?) (?:saying|that says|containing) (\uE000\d+\uE001)$/i.exec(line))){
      line='draft an email to '+m[1]+' about '+m[2]+': '+m[3];
    }
    // Never let a failed dependency turn into part of the preceding name.
    if(i && /^(?:give|block|put|leave|save|start|set up)\b/i.test(line))
      throw Error('Please clarify step '+(i+1)+'. No steps were applied.');
    normalized.push(line);
  }
  return normalized.join(', then ');
}

// Resolve a single backlog assignment after protecting quotes and checking
// conditions. Leave normal review, board lookup and duplicate checks intact.
function scoutBacklogTask(encoded,strings){
  const request=encoded.replace(/^(?:please |(?:can|could|would) you |i need to )/i,'')
    .replace(/[.?]?\s+can you do that\?$/i,'').replace(/[.?]$/,'');
  const start=/^(?:add|create) (?:a )?(?:new )?task (.+)$/i.exec(request);
  if(!start || !/\bbacklog\b/i.test(start[1]) || !/\bassign (?:it|this|the task) to\b/i.test(start[1]))return;
  // Never fall back to a greedy task title on an incomplete assignment.
  const assignment=/^(.+?)\s+and assign (?:it|this|the task) to ([\p{L}][\p{L}'’-]*(?: [\p{L}][\p{L}'’-]*){0,3}|\uE000\d+\uE001)[.?]?\s+(?:it['’]s |it is )?due (?:on )?(.+)$/iu.exec(start[1]);
  if(!assignment)return null;
  const [,description,owner,date]=assignment;
  const first=/^(?:in|to) (?:the )?(.+?) backlog (?:named|called|titled) (.+)$/i.exec(description);
  const last=/^(?:named|called|titled) (.+) (?:to|in) (?:the )?(.+?) backlog$/i.exec(description);
  if(!!first===!!last)return null;
  const board=first?first[1]:last[2],title=first?first[2]:last[1];
  const restore=value=>{
    const token=/^\uE000(\d+)\uE001$/.exec(value);
    if(token)return strings[+token[1]];
    if(!/^[\p{L}\d][\p{L}\d '+&/’_-]*$/u.test(value) ||
       /\b(?:then|also|unless|after|before|instead|pending|only|backlog|(?:and|or) (?:add|send|post|delete|create|move|assign|schedule|cancel|draft|email|give|rename|remove|mark|share))\b/i.test(value))return;
    return value;
  };
  const [folder,task,assignee]=[board,title,owner].map(restore);
  if(!folder||!task||!assignee||/\b(?:or|and|due)\b/i.test(owner))return null;
  let due=date;
  if(!/^(?:today|tomorrow|\d{4}-\d\d-\d\d)$/i.test(date)){
    const raw=/^([a-z]+) (\d{1,2})(?:,? (\d{4}))?$/i.exec(date);
    if(!raw)return null;
    const month='january february march april may june july august september october november december'.split(' ').indexOf(raw[1].toLowerCase())+1;
    if(!month)return null;
    const now=new Date(),d=+raw[2];
    const future=month>now.getMonth()+1 || (month===now.getMonth()+1 && d>=now.getDate());
    const year=raw[3]?+raw[3]:now.getFullYear()+(future?0:1);
    if(year<1000 || !d || d>new Date(year,month,0).getDate())return null;
    due=year+'-'+String(month).padStart(2,'0')+'-'+String(d).padStart(2,'0');
  }
  return validateAssistantActions([{action:'add_task',title:task,folder,assignee,due}]);
}

function assistantLocalActions(prompt) {
  // A narrative followed by a quantitative question can include "then".
  // Do not treat the story as a series of workspace instructions.
  // Directions about how to present an answer can follow the question.
  if(/\d/.test(prompt) && /\b(?:how (?:many|much|far|long|old|fast)|what (?:is|was|percent|fraction))\b[^?]*\?(?:\s+(?:please )?(?:explain|show|give|answer|round|return|use|in|briefly)\b[\s\S]*)?\s*$/i.test(prompt) &&
     !/^(?:(?:please|can you|could you|would you|scout)[, ]+)*(?:create|make|add|append|rename|move|open|enter|star|mark|assign|set|complete|schedule|cancel|draft|save|block|send|give|start)\b/i.test(prompt.trim()))return null;
  // Protect quoted names and content while separating independent commands.
  if(/^(?:please )?open tasks(?:[?.!]|$| (?:assigned to|due|today|in)\b)/i.test(prompt.trim()))return null;
  const strings=[];
  if(/[\uE000\uE001]/.test(prompt))return null;
  let protectedText=prompt.trim().replace(/"([^"]*)"|“([^”]*)”/g,(_,a,b)=>'\uE000'+(strings.push(a??b)-1)+'\uE001');
  // An explicitly unsent dictation can have no quote marks. Preserve its punctuation.
  const spoken=/^(?:please )?(?:prepare|write|save|leave) an? unsent (?:email )?draft to ([^\s@]+@[^\s@]+) (?:titled|about|with subject) ([^,;.!?\n]+?) (?:saying|that says|containing) (.+)$/i.exec(protectedText);
  if(spoken && !protectedText.includes('\uE000') && !/\b(?:if|unless|after|when)\b/i.test(spoken[2])){
    const body=spoken[3].replace(/\s+(?:please )?(?:do not|don['’]t|never) send(?: it| this| the email)?[.!]?$/i,'');
    if(body.trim() && !/(?:,? then|[.;!?])\s+(?:create|move|schedule|send|block|draft|add|delete)\b/i.test(body))
      return validateAssistantActions([{action:'draft_email',to:spoken[1],subject:spoken[2].trim(),body}]);
  }
  // A trailing "don't send" qualifies an unsent draft, never a send operation.
  if(/\bdraft\b/i.test(protectedText))protectedText=protectedText.replace(/[.,;]?\s+(?:please )?(?:do not|don['’]t|never) send(?: it| this| the email)?[.!]?$/i,'');
  if(/["“”]/.test(protectedText) || /\b(?:don['’]t|do not|never|unless|instead of|without asking|if|once|until after|when|provided that|as soon as)\b/i.test(protectedText))return null;
  if(/\b(?:create|make|add|schedule|block|save|move|rename|start|assign|draft|complete|mark)\b/i.test(protectedText) &&
     /\b(?:only after|only upon|subject to|pending approval|as long as|after (?:you|we|they|the|my|our|approval|[^.!?\n]{1,90}\b(?:confirm|approv|repl|respond|accept)\w*))\b/i.test(protectedText))
    throw Error('Please ask again once the condition is met. No changes were made.');
  const backlog=scoutBacklogTask(protectedText,strings);
  if(backlog!==undefined)return backlog;
  const encoded=scoutCommandPhrases(protectedText,strings);
  if(encoded===null)return null;
  const read=value=>(value || '').trim().replace(/\uE000(\d+)\uE001/g,(token,n)=>strings[n]??token);
  const verb='(?:create|make|add|append|rename|move|open|enter|star|unstar|mark|assign|set|complete|schedule|reschedule|cancel|draft)';
  if(/\bthen (?:give|block|put|leave|save|start|set up)\b/i.test(encoded))return null;
  const steps=encoded.split(new RegExp('(?:[;\\n]+\\s*(?:then\\s+)?|,?\\s+(?:and\\s+then|then)\\s+)(?='+verb+'\\b)','i'));
  const parts=steps.flatMap(step=>/^(?:(?:please|can you|could you|would you)\s+)*(?:create|make) (?:a |new )*(?:folder|project)\s+.+?\s+with (?:these |the )?tasks\b/i.test(step.trim())
    ? [step] : step.split(new RegExp(',?\\s+and\\s+(?='+verb+'\\b)','i')));
  const actions=[];
  for (const raw of parts) {
    const line=raw.trim().replace(/^(?:(?:please|can you|could you|would you)\s+)+/i,'').replace(/[.!?]$/,'');
    // A leftover connector is an unsupported continuation, not part of
    // a name. Do not execute a prefix and silently drop an instruction.
    if(/\bthen\s+\S/i.test(line) || /\b(?:and|[.])\s+(?:email|notify|publish|extract|organize|list|send|delete|share|summarize|generate|convert|build)\b/i.test(line))
      throw Error('Please clarify the next step. No changes were made.');
    let m,action;
    if ((m=/^(?:create|make) (?:a |new )*(?:folder|project)\s+(?:(?:called|named)\s+)?(.+?)\s+with (?:these |the )?tasks\s*:?\s+(.+)$/i.exec(line))) {
      const project=read(m[1]);
      const titles=m[2].split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(read);
      actions.push({action:'create_folder',name:project},...titles.map(title=>({action:'add_task',title,folder:project})));
      continue;
    }
    if (/^(?:create|make|add)\s+.*?\b(?:called|named|titled)\s+.+?\s+(?:from|with|based on|using|about|containing)\s/i.test(line))return null;
    if (/^(?:create|make|add) (?:a |new )*(?:task|project|folder)\s+(?:list\s+)?(?:from|based on|using)\b/i.test(line))return null;
    if ((m=/^(?:create|make|add) (?:an? |new )*(project|folder)\s+(?:(?:called|named)\s+)?(.+?)(?:\s+(?:in|under)\s+(.+))?$/i.exec(line)))
      action={action:'create_folder',name:read(m[2]),destination:read(m[3])};
    else if ((m=/^(?:create|make|add) (?:a |new )*note\s+(?:(?:called|named)\s+)?(.+?)\s*:\s*(\uE000\d+\uE001) in folder (.+)$/i.exec(line)))
      action={action:'create_note',name:read(m[1]),text:read(m[2]),destination:read(m[3])};
    else if ((m=/^(?:create|make|add) (?:a |new )*note\s+(?:(?:called|named)\s+)?(.+?)\s*:\s*(.+)$/is.exec(line)))
      action={action:'create_note',name:read(m[1]),text:read(m[2])};
    else if ((m=/^(?:create|make|add) (?:a |new )*note\s+(?:(?:called|named)\s+(.+)|([\uE000]\d+[\uE001]))$/i.exec(line)))
      action={action:'create_note',name:read(m[1] || m[2]),text:''};
    else if ((m=/^(?:create|make|add) (?:a |an |new |blank |empty )*(doc(?:ument)?|sheet|spreadsheet|workbook|presentation|slide deck|drawing|chart|dashboard|form|survey)\s+(?:(?:called|named|titled)\s+(.+)|([\uE000]\d+[\uE001]))$/i.exec(line))){
      const fileType={doc:'Doc',document:'Doc',sheet:'Sheet',spreadsheet:'Sheet',workbook:'Sheet',presentation:'Slide','slide deck':'Slide',drawing:'Drawing',chart:'Chart',dashboard:'Chart',form:'Form',survey:'Form'}[m[1].toLowerCase()];
      action={action:'create_file',fileType,name:read(m[2] || m[3])};
    }
    else if ((m=/^append (.+?) to (?:the note |note )?(.+)$/is.exec(line)))
      action={action:'append_note',text:read(m[1]),file:read(m[2])};
    else if ((m=/^(?:add|create) (?:a |new )*task\s+(?:(?:called|named)\s+)?(.+?) assigned to (.+?) (?:in|to) (?:the )?(?:folder|project) (.+?)(?: due (.+))?$/i.exec(line)))
      action={action:'add_task',title:read(m[1]),folder:read(m[3]),assignee:read(m[2]),due:read(m[4])};
    else if ((m=/^(?:add|create) (?:a |new )*task\s+(?:(?:called|named)\s+)?(.+?)(?:\s+(?:to|in)\s+(?:(?:the )?(?:folder|project) )?(.+?))?(?:\s+assigned to\s+(.+?))?(?:\s+due\s+(.+))?$/i.exec(line)))
      action={action:'add_task',title:read(m[1]),folder:read(m[2]) || 'this folder',assignee:read(m[3]),due:read(m[4])};
    else if ((m=/^mark (?:the task |task )?(.+?) (?:as )?(to do|in progress|done|complete|completed)(?: in (?:(?:folder|project) )?(.+))?$/i.exec(line)))
      action={action:'set_task_status',title:read(m[1]),status:/^complet/i.test(m[2])?'Done':m[2],folder:read(m[3]) || 'this folder'};
    else if ((m=/^complete (?:the task |task )?(.+?)(?: in (?:(?:folder|project) )?(.+))?$/i.exec(line)))
      action={action:'set_task_status',title:read(m[1]),status:'Done',folder:read(m[2]) || 'this folder'};
    else if ((m=/^assign (?:the task |task )?(.+?) to (.+?)(?: in (?:(?:folder|project) )?(.+))?$/i.exec(line)))
      action={action:'update_task',title:read(m[1]),assignee:read(m[2]),folder:read(m[3]) || 'this folder'};
    else if ((m=/^set (?:the )?(?:deadline|due date) for (.+?) to (\S+)(?: in (?:(?:folder|project) )?(.+))?$/i.exec(line)))
      action={action:'update_task',title:read(m[1]),due:read(m[2]),folder:read(m[3]) || 'this folder'};
    else if ((m=/^reschedule (?:the )?(?:meeting|event) (.+?) to (today|tomorrow|\d{4}-\d\d-\d\d)[T ](?:at )?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?: (?:to|until) (\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?$/i.exec(line)))
      action={action:'reschedule_event',event:read(m[1]),...assistantTimeRange(m[2],m[3],m[4])};
    else if ((m=/^cancel (?:the )?(?:meeting|event) (.+)$/i.exec(line)))
      action={action:'cancel_event',event:read(m[1])};
    else if ((m=/^(?:take |add |save )?(?:meeting )?notes? (?:for|on) (.+?):\s*(.+)$/is.exec(line)))
      action={action:'meeting_notes',event:read(m[1]),text:read(m[2])};
    else if ((m=/^(rename|move) (?:the file )?(.+?) (?:to|into) (?:the folder |the project )?(.+)$/i.exec(line)))
      action={action:m[1].toLowerCase(),file:read(m[2]),[m[1].toLowerCase()==='rename'?'name':'destination']:read(m[3])};
    else if ((m=/^(?:open|enter) (?:the )?(?:(?:file|folder|project|document) )?(.+)$/i.exec(line)))
      action={action:'open_file',file:read(m[1])};
    else if ((m=/^(star|unstar) (.+)$/i.exec(line))) action={action:m[1].toLowerCase(),file:read(m[2])};
    else if ((m=/^(?:schedule|create)\s+(?:(?:an? )?(event|meeting)\s+)?(.+?) (?:on |for |at )?(today|tomorrow|\d{4}-\d\d-\d\d)(?:[T ](?:(?:at|from) )?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?(?:\s*(?:to|until)\s*(?:(\d{4}-\d\d-\d\d)T)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?$/i.exec(line))) {
      action={action:m[1]?.toLowerCase()==='meeting'?'schedule_meeting':'schedule_event',title:read(m[2]),...assistantTimeRange(m[3],m[4],m[6],m[5])};
    } else if ((m=/^draft (?:an? )?email(?: to (\S+?))? (?:about|with subject|titled) (.+?)(?:\s*:\s*(.+))?$/is.exec(line)))
      action={action:'draft_email',to:read(m[1]),subject:read(m[2]),body:read(m[3])};
    if (!action) {
      if (parts.length>1 && actions.length) throw Error('I could not interpret “'+read(raw)+'”. No steps were applied.');
      return null;
    }
    actions.push(action);
  }
  return validateAssistantActions(actions);
}

// Add elapsed minutes, including midnight and daylight-saving transitions.
// Reject dates JavaScript would silently roll into the following month.
function assistantBlockEnd(day,clock,minutes){
  const pad=n=>String(n).padStart(2,'0');
  const local=d=>[String(d.getFullYear()).padStart(4,'0'),pad(d.getMonth()+1),pad(d.getDate())].join('-')+
    'T'+pad(d.getHours())+':'+pad(d.getMinutes());
  if(!/^\d/.test(day)){
    const now=new Date();
    if(/^tomorrow$/i.test(day))now.setDate(now.getDate()+1);
    day=local(now).slice(0,10);
  }
  const when=day+'T'+clock,start=new Date(when);
  if(local(start)!==when)throw Error('That date or time does not exist.');
  const end=new Date(+start+minutes*60000);
  if(end.getFullYear()>9999 || +new Date(local(end))!==+end)
    throw Error('Choose an unambiguous end time.');
  return local(end);
}

function assistantTimeRange(day,from,to,endDay=day){
  const period=to?.match(/(?:am|pm)$/i)?.[0];
  if(period && from && !/[ap]m/i.test(from) && !/^(?:0\d|1[3-9]|2\d)/.test(from)){
    from+=period;
    if(assistantClockTime(from)>=assistantClockTime(to))throw Error('Specify AM or PM for both times.');
  }
  return {start:day+(from?'T'+assistantClockTime(from):''),end:to?endDay+'T'+assistantClockTime(to):''};
}

function assistantClockTime(text) {
  const [,hours,minutes,period]=/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(text.trim());
  if(period && (+hours<1 || +hours>12))throw Error('Use a time between 1 and 12 with AM or PM.');
  const hour=period ? +hours%12+(period.toLowerCase()==='pm'?12:0) : +hours;
  if(hour>23 || +minutes>59)throw Error('Use a valid hour and minute.');
  return String(hour).padStart(2,'0')+':'+(minutes || '00');
}

function scoutSendEmailCommand(prompt){
  if(/\b(?:(?:do not|don['’]t|never) (?:send|deliver)|draft only|save (?:it )?as a draft)\b/i.test(prompt))return null;
  const match=/^(?:(?:please|(?:can|could|would) you)\s+)*send (?:an? |the )?(?:email|e-mail) to ([^:\n]+?) (?:about|with (?:the )?subject|titled) (.+?):[ \t]*([\s\S]+)$/i.exec(prompt.trim());
  if(!match)return null;
  const [,to,subject,body]=match;
  if(!to.split(',').every(address=>/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(address.trim())))return null;
  return {operation:'send_email',to,subject:subject.replace(/^["“](.+)["”]$/,'$1'),body};
}

// Resolve relative dates in the requested zone, including daylight saving time.
function scoutCalendarInvite(prompt){
  const match=/^(?:please\s+)?(?:add|schedule|create)\s+(?:an?\s+)?(event|meeting)\s+(?:for\s+)?(today|tomorrow)\s+at\s+(\d{1,2}(?::\d\d)?\s*[ap]m)(?:\s+(central|eastern|mountain|pacific)(?: time)?)?[.,;]?\s+(?:and\s+)?invite\s+([^\s@]+@[^\s@]+\.[a-z]{2,})\.?$/i.exec(prompt.trim());
  if(!match)return null;
  const [,kind,day,clock,zone,to]=match;
  const timeZone={central:'America/Chicago',eastern:'America/New_York',mountain:'America/Denver',pacific:'America/Los_Angeles'}[zone?.toLowerCase()];
  const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone,dateStyle:'short',timeStyle:'short',hourCycle:'h23'});
  const wallTime=date=>Date.parse(formatter.format(date).replace(' ','T')+'Z');
  const date=formatter.format(new Date()).slice(0,10);
  const target=Date.parse(date+'T'+assistantClockTime(clock)+'Z')+(/tomorrow/i.test(day)?86400000:0);
  if(!Number.isFinite(target))throw Error('Check the event time.');
  let start=target;
  for(let i=0;i<2;i++)start+=target-wallTime(start);
  if(wallTime(start)!==target)throw Error('That time does not exist in the selected time zone.');
  return {operation:'create_event',subject:/meeting/i.test(kind)?'Meeting':'Event',body:'',to,
    start:calendarTime(new Date(start)),end:calendarTime(new Date(start+3600000))};
}

function assistantCalendarValue(input) {
  const iso=input.trim();
  if(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::00(?:\.0+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(iso) && Number.isFinite(Date.parse(iso))){
    const wall=iso.slice(0,16).toUpperCase();
    if(new Date(wall+'Z').toISOString().slice(0,16)!==wall)throw Error('That date or time does not exist.');
    const instant=new Date(iso),local=calendarTime(instant);
    if(+calendarDate(local)!==+instant)throw Error('Choose an unambiguous local time.');
    return local;
  }
  input=iso.replace(/(T\d\d:\d\d):00(?:\.0+)?$/, '$1');
  let value=input.trim().replace(/^(today|tomorrow)(?=T|$)/i,day=>{
    const d=new Date();if(day.toLowerCase()==='tomorrow')d.setDate(d.getDate()+1);
    return calendarTime(d,true);
  });
  const match=/^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(value);
  if(!match)throw Error('Use a date like 2026-12-15 or a local time like 2026-12-15T09:30.');
  const date=calendarDate(value);
  if(Number.isNaN(+date) || calendarTime(date,!match[4])!==value)throw Error('That date or time does not exist.');
  return value;
}

function assistantWrittenContent(type,text,name='') {
  let content;
  try { content=JSON.parse(text); } catch { throw Error('Scout returned invalid file content.'); }
  if(['Doc','Snippet'].includes(type) && typeof content==='string' && content.trim())return content;
  if(type==='Form' && Array.isArray(content) && content.length && content.length<=80 &&
      content.every(question=>typeof question==='string' && question.trim())){
    return {description:'',questions:content,fields:content.map(label=>({id:crypto.randomUUID(),label,type:'text',required:false,options:[]})),responses:[]};
  }
  if(Array.isArray(content) && content.length && content.length<=500 && content.every(row=>Array.isArray(row) && row.length &&
      row.length<=64 && row.every(cell=>typeof cell==='string' || (type!=='Slide' && Number.isFinite(cell))))){
    if(type==='Database')return scoutPatchContent({type,content:newBriqDatabase()},{operation:'append_rows',rows:content});
    if(type==='Slide' && content.every(row=>row.length===2))return content;
    if(type==='Sheet')return content.map(row=>row.map(String));
    if(type==='Chart'){
      const report=Object.assign(newChartReport(),chartDataset(content));
      report.source.name=scoutChartSource;
      return scoutChartReport(report,{title:name});
    }
  }
  throw Error('Scout returned content that does not fit the requested file type.');
}

function prepareAssistantActions(actions,scope,attached,priorId,events=new Map(),request) {
  const calendar=new Map(),cancelled=[];
  // Track only items actually created by this request. A file returned by an
  // earlier read or edit is still an existing file, even in the same batch.
  const createdIds=new Set(request?.createdIds),editedIds=new Set();
  function editing(id){
    if(!createdIds.has(id))editedIds.add(id);
  }
  validateAssistantActions(actions);
  let next=[...files],openFile;
  const openEdits=new Map();
  const records=[],links=new Map(),lines=[],details=new Map();
  let summary;
  const permitted=new Set([scope?.item?.id,scope?.parent,...(scope?.items || []).map(f=>f.id),...attached.map(s=>s.file?.id)].filter(Boolean));
  const parent=scope?.parent ?? scope?.item?.parent;
  if(parent && !files.some(f=>f.id===parent && isContainer(f) && !f.trash))throw Error('The selected folder is no longer available.');
  if(scope?.readRoot){
    const selected=files.find(f=>f.id===scope.readRoot && !f.trash);
    if(!selected)throw Error('The selected reading folder is no longer available.');
    const allowed=new Set([...fileTree(selected).filter(f=>!f.trash).map(f=>f.id),...attached.map(s=>s.file?.id)]);
    for(const id of permitted)if(!allowed.has(id))permitted.delete(id);
  }
  let lastStep;
  let last=priorId && permitted.has(priorId)?priorId:scope?.item?.id || scope?.parent;
  const matches=(a,b)=>a.trim().toLowerCase()===b.trim().toLowerCase();
  function resolve(name,filter=()=>true) {
    let candidates=next.filter(f=>permitted.has(f.id) && !f.trash && !f.assistantChat && filter(f));
    if (/^(it|this|this file|this project|that project|this folder|that folder|this note)$/i.test(name)){
      const focused=/^this\b/i.test(name) && (scope?.item?.id || scoutCurrentEditor()?.readFile()?.id || scope?.parent);
      const id=lastStep && candidates.some(f=>f.id===lastStep)?lastStep:focused && candidates.some(f=>f.id===focused)?focused:last;
      candidates=candidates.filter(f=>f.id===id);
    }
    else candidates=candidates.filter(f=>f.id===name || matches(f.name,name));
    if(candidates.length!==1)throw Error(candidates.length?'More than one item is named “'+name+'”. Choose a folder or attach the exact item.':'Could not find “'+name+'” in the selected context. Choose its folder, open its page, or attach it.');
    return candidates[0];
  }
  function destination(name) {
    if(!name)return scope?.parent ?? scope?.item?.parent ?? null;
    if(/^(home|workspace root)$/i.test(name))return null;
    return resolve(name,isContainer).id;
  }
  function checkName(name,parent,type,id) {
    if(next.some(f=>!f.trash && f.id!==id && f.type===type && f.parent===parent && matches(f.name,name)))
      throw Error('“'+name+'” already exists in that location.');
  }
  function keep(file,label,taskId) {
    if(next.some(f=>f.id===file.id)){
      editing(taskId || file.id);
      next=next.map(f=>f.id===file.id?file:f);
    }else{
      createdIds.add(file.id);
      next.push(file);
    }
    permitted.add(file.id);last=lastStep=file.id;
    // Keep the board as the destination for a new project or several different tasks.
    const link={id:file.id,name:file.name};
    if(taskId){
      if(!links.has(file.id) || links.get(file.id).taskId===taskId)link.taskId=taskId;
      else link.showTasks=true;
    }
    links.set(file.id,link);
    lines.push(label);
  }
  for(const a of actions){
    if(['create_folder','create_note','create_file','write_file'].includes(a.action)){
      if(['create_file','write_file'].includes(a.action) && !assistantFileTypes.includes(a.fileType))throw Error('Choose a supported workspace file type.');
      const type=a.fileType || {create_folder:'Folder',create_note:'Note'}[a.action];
      const parent=destination(a.destination),name=a.name.trim();
      checkName(name,parent,type);
      const content=a.action==='write_file' ? assistantWrittenContent(type,a.text,name) : a.text;
      keep({...create(type,name,content),parent},'Created '+type.toLowerCase()+' “'+name+'”.');
    } else if(a.action==='open_file'){
      if(/^(?:workspace|workspace root|workspace home)$/i.test(a.file.trim())){
        openFile=null;
        lines.push('Opening Workspace Home.');
        continue;
      }
      const file=resolve(a.file);
      openFile=last=lastStep=file.id;
      links.set(file.id,{id:file.id,name:file.name});
    } else if(['reschedule_event','cancel_event','meeting_notes'].includes(a.action)){
      const choices=[...events.values(),...records].filter(r=>['meeting','event'].includes(r.type) && (r.id===a.event || matches(r.title,a.event)));
      if(choices.length!==1)throw Error('Choose one Briq event by date and title from your calendar.');
      const record=choices[0];
      if(calendar.has(record.id) && !calendar.get(record.id))throw Error('That event is already cancelled.');
      if(!records.includes(record) && JSON.stringify(workspaceRecords.find(r=>r.id===record.id))!==JSON.stringify(record))
        throw Error('The event changed. Check your calendar again.');
      if(a.action==='meeting_notes'){
        if(!a.text?.trim())throw Error('Supply the notes or select a transcript.');
        const previous=next.find(f=>!f.trash && f.type==='Note' && f.meetingId===record.id && !f.meetingArchiveKey);
        if(previous && (scoutEditors().some(({editor})=>editor.routeFile?.id===previous.id) || existingSharedId(previous)))
          throw Error('Edit the open or shared meeting note directly.');
        const note=previous || {...create('Note',record.title+' · Meeting notes',''),parent:destination(),meetingId:record.id,note:{labels:['Meetings'],items:[]}};
        keep({...note,content:[note.content,a.text.trim()].filter(Boolean).join('\n'),updated:Date.now()},'Saved notes for “'+record.title+'”.');
        continue;
      }
      if(record.series || record.repeat || records.includes(record) || calendar.has(record.id))
        throw Error('Choose a single existing non-repeating event.');
      editing(record.id);
      if(a.action==='cancel_event'){
        calendar.set(record.id,null);cancelled.push(record);
        lines.push('Removed “'+record.title+'” from the Briq calendar.');
      }else{
        const when=assistantCalendarValue(a.start),allDay=when.length===10;
        const duration=+calendarDate(record.end)-calendarDate(record.when);
        const end=a.end?assistantCalendarValue(a.end):calendarTime(new Date(+calendarDate(when)+(duration>0 && !!record.allDay===allDay ? duration : allDay?86400000:3600000)),allDay);
        if(end.length!==when.length || end<=when)throw Error('Choose an end after the start.');
        calendar.set(record.id,{...record,when,end,allDay,updated:Date.now()});
        links.set(record.id,{id:record.id,record:true,name:record.title});
        lines.push('Moved “'+record.title+'” to '+when.replace('T',' ')+' on the Briq calendar.');
      }
    } else if(['schedule_event','schedule_meeting','draft_email'].includes(a.action)){
      let record;
      if(a.action!=='draft_email'){
        const when=assistantCalendarValue(a.start),allDay=when.length===10;
        const until=calendarDate(when);
        if(allDay)until.setDate(until.getDate()+1);else until.setTime(+until+3600000);
        const end=a.end?assistantCalendarValue(a.end):calendarTime(until,allDay);
        if(end.length!==when.length || end<=when)throw Error('Choose an end after the start using the same date format.');
        record={id:crypto.randomUUID(),type:a.action==='schedule_meeting'?'meeting':'event',title:a.title.trim(),when,end,allDay,body:'',guests:[],availability:'busy'};
        lines.push('Scheduled “'+record.title+'” on the workspace calendar for '+when.replace('T',' ')+'.');
      }else{
        const to=(a.to || '').trim();
        if(to && to.split(',').some(email=>!/^\s*[^\s@,]+@[^\s@,]+\.[^\s@,]+\s*$/.test(email)))throw Error('Check the recipient email address.');
        record={id:crypto.randomUUID(),type:'draft',title:a.subject.trim(),recipient:to,body:a.body || '',updated:Date.now()};
        lines.push('Saved email draft “'+record.title+'”.');
      }
      createdIds.add(record.id);
      records.push(record);links.set(record.id,{id:record.id,record:true,name:record.title});
    } else if(['add_task','update_task','set_task_status'].includes(a.action)){
      const project=resolve(a.folder,f=>f.type==='Folder'),tasks=[...(project.tasks || [])];
      const existing=tasks.filter(t=>matches(t.title,a.title));
      const due=a.due?assistantCalendarValue(a.due):'';
      if(due.length>10)throw Error('Use a date for the task deadline.');
      if(a.action==='add_task'){
        if(existing.length)throw Error('“'+a.title+'” is already on this board.');
        tasks.push({id:crypto.randomUUID(),title:a.title.trim(),status:'To do',due,workedAt:Date.now(),assignee:(a.assignee || '').trim(),description:'',fileId:null});
        createdIds.add(tasks.at(-1).id);
        keep({...project,tasks,updated:Date.now()},'Added “'+a.title+'” to '+project.name+'.',tasks.at(-1).id);
      }else{
        if(existing.length!==1)throw Error('Choose a single existing task named “'+a.title+'” in '+project.name+'.');
        const index=tasks.indexOf(existing[0]);
        if(a.action==='update_task'){
          const assignee=a.assignee?.trim();
          if(!assignee && !due)throw Error('Supply an assignee or a due date.');
          tasks[index]={...tasks[index],workedAt:Date.now(),...(assignee?{assignee}:{}),...(due?{due}:{})};
          keep({...project,tasks,updated:Date.now()},'Updated “'+a.title+'” in '+project.name+'.',tasks[index].id);
          continue;
        }
        const stage=projectStages.find(s=>matches(s,a.status));
        if(!stage)throw Error('Choose To do, In progress, or Done.');
        tasks[index]={...tasks[index],status:stage,workedAt:Date.now()};
        keep({...project,tasks,updated:Date.now()},'Marked “'+a.title+'” '+stage+' in '+project.name+'.',tasks[index].id);
      }
    }else{
      const file=resolve(a.file);
      let base=file;
      if(file.sharedDocument || existingSharedId(file))throw Error('Use the shared editor to change this file.');
      const owner=scoutOwner(file.id),editor=owner.scoutEditorHere();
      if(editor?.routeFile?.id===file.id && !openEdits.has(file.id)){
        if(!editor.assistantBase || !editor.acceptAssistantFile)throw Error('Finish editing this file before making this change.');
        if(editor.dirty())scoutCheckVersion(editor,request);
        base=editor.assistantBase(file);
        openEdits.set(file.id,{owner,editor,base,version:editor.scoutVersion?.()});
      }
      const updated={...base,updated:Date.now()};
      let label;
      if(a.action==='rename'){
        updated.name=a.name.trim();checkName(updated.name,file.parent,file.type,file.id);
        label='Renamed “'+file.name+'” to “'+updated.name+'”.';
      }else if(a.action==='move'){
        if(!a.destination?.trim())throw Error('Choose a destination folder.');
        const parent=destination(a.destination);
        const seen=new Set([file.id]);let ancestor=parent;
        while(ancestor){if(seen.has(ancestor))throw Error('A folder cannot move inside itself.');seen.add(ancestor);ancestor=next.find(f=>f.id===ancestor)?.parent;}
        checkName(file.name,parent,file.type,file.id);updated.parent=parent;label='Moved “'+file.name+'” to '+(next.find(f=>f.id===parent)?.name || 'Home')+'.';
      }else if(a.action==='append_note'){
        if(file.type!=='Note' || !a.text?.trim())throw Error('Choose a note and supply the text to append.');
        summary=file.name;
        details.set(lines.length,'Add “'+a.text.trim()+'” to “'+file.name+'”.');
        updated.content=[base.content,a.text.trim()].filter(Boolean).join('\n');label='Updated note “'+file.name+'”.';
      }else{
        updated.starred=a.action==='star';label=(updated.starred?'Starred':'Unstarred')+' “'+file.name+'”.';
      }
      keep(updated,label);
    }
  }
  const verbs={Created:'Create',Saved:'Save',Moved:'Move',Removed:'Remove',Scheduled:'Schedule',
    Added:'Add',Updated:'Update',Marked:'Mark',Renamed:'Rename',Starred:'Star',Unstarred:'Unstar',Opening:'Open'};
  const preview=lines.map((line,index)=>details.get(index) || line.replace(/^\w+/,verb=>verbs[verb] || verb)).join('\n');
  if(summary && links.size>1){
    const topics=[...links.values()].map(link=>link.name);
    summary=topics.length===2?topics.join(' · '):topics[0]+' + '+(topics.length-1)+' more';
  }else if(!summary && actions.length>1)summary='Approve '+actions.length+' workspace actions.';
  // The review describes each proposed operation. The reply describes
  // the resulting workspace, using only values from the validated batch.
  const text=scoutWorkspaceOutcome(actions,lines,records,links,next);
  return {files:next,records,calendar,cancelled,createdIds,editedIds,openEdits,openFile,links:[...links.values()],preview,summary,text};
}

function scoutWorkspaceOutcome(actions,lines,records,links,next){
  const [first,...rest]=actions;
  const items=[...links.values()];
  if(first.action==='create_folder' && items.length===1 && rest.every(a=>a.action==='add_task')){
    const folder=items[0].name;
    if(!rest.length)return 'I created the **'+folder+'** folder.';
    return 'I set up **'+folder+'** '+(rest.length===1?
      'and added “'+rest[0].title.trim()+'” as the first task.':'with '+rest.length+' tasks.');
  }
  if(actions.every(a=>a.action==='add_task') && items.length===1){
    return 'I added '+(rest.length?actions.length+' tasks':'“'+first.title.trim()+'”')+' to **'+items[0].name+'**.';
  }
  if(items.length===1 && rest.length===1 && rest[0].action==='move' &&
      ['create_note','create_file','write_file'].includes(first.action)){
    const file=next.find(f=>f.id===items[0].id);
    const parent=next.find(f=>f.id===file.parent);
    return 'I saved **'+file.name+'** in '+(parent?.name || 'Home')+'.';
  }
  if(actions.every(a=>['create_note','create_file','write_file','create_folder','draft_email','schedule_meeting','schedule_event'].includes(a.action))){
    if(items.length===1){
      const name=items[0].name;
      const record=records[0];
      if(record?.type==='draft')return 'I saved **'+name+'** as an email draft.';
      if(record){
        const {date,time}=scheduleTimeParts(record);
        return 'I scheduled **'+name+'** for '+date+(record.allDay?' (all day)':' at '+time)+'.';
      }
      const file=next.find(row=>row.id===items[0].id);
      return 'I saved **'+name+'** in '+(next.find(f=>f.id===file?.parent)?.name || 'Space')+'.';
    }
    const list=new Intl.ListFormat(undefined,{type:'conjunction'}).format(items.map(item=>'“'+item.name+'”'));
    if(!records.length && items.length===2)return 'I saved '+list+'.';
    const groups=[];
    const count=(n,what,plural=what+'s')=>{if(n)groups.push(n+' '+(n===1?what:plural));};
    count(items.length-records.length,'workspace item');
    count(records.filter(r=>r.type==='draft').length,'email draft');
    count(records.filter(r=>r.type!=='draft').length,'calendar entry','calendar entries');
    return 'I saved '+new Intl.ListFormat(undefined).format(groups)+'.';
  }
  if(lines.length===1 && /^(?:Updated|Moved|Renamed|Starred|Unstarred|Marked|Removed) /.test(lines[0]))
    return 'I '+lines[0][0].toLowerCase()+lines[0].slice(1);
  return lines.join('\n') || 'Here’s the workspace item you asked for.';
}

if(typeof module!=='undefined' && module.exports) module.exports={assistantActionTool,validateAssistantActions,assistantLocalActions};

function scoutPlanEdits(plan){
  const before=new Map(files.map(file=>[file.id,file]));
  const edits=plan.files.filter(file=>before.get(file.id)!==file).map(after=>({
    before:plan.openEdits.get(after.id)?.base || before.get(after.id),after
  }));
  for(const [id,after] of plan.calendar)edits.push({record:true,before:workspaceRecords.find(row=>row.id===id),after});
  for(const after of plan.records)edits.push({record:true,after});
  return edits;
}

function commitAssistantActions(plan, thread, webCitations, checkpoint) {
  for(const [id,{owner,editor,version}] of plan.openEdits){
    if(owner.scoutEditorHere()!==editor || scoutOwner(id)!==owner || editor.scoutVersion?.()!==version)
      throw Error('This file changed while Scout was preparing your request.');
  }
  const message={id:crypto.randomUUID(),role:'assistant',at:Date.now(),text:plan.text,links:plan.links,checkpoint,...(webCitations?{webCitations}:{})};
  if(plan.cancelled?.length && !plan.links.length){
    message.notificationTarget={type:'Calendar',provider:'local',day:plan.cancelled[0].when.slice(0,10)};
  }
  const updated=scoutReplyThread(thread,message,scoutPlanEdits(plan));
  const withReply=plan.files.map(f=>f.id===thread.id?updated:f);
  const nextRecords=workspaceRecords.map(r=>plan.calendar.has(r.id)?plan.calendar.get(r.id):r).filter(Boolean);
  commitScoutRecords(withReply,[...nextRecords,...plan.records],plan.calendar.size || plan.records.length);
  for(const [id,{owner,editor}] of plan.openEdits){
    if(owner!==window)owner.scoutSyncFiles();
    editor.acceptAssistantFile(files.find(f=>f.id===id));
  }
  render();
}

function commitScoutRecords(withReply,nextRecords,recordsChanged){
  const fileKey='synchronous.files';
  const currentFiles=JSON.parse(workspaceStorage.getItem(fileKey) || 'null') || files;
  const mergedFiles=mergeChangedRecords(files,withReply,currentFiles);
  const previousRecords=workspaceStorage.getItem(recordsKey);
  const mergedRecords=mergeChangedRecords(workspaceRecords,nextRecords,JSON.parse(previousRecords || '[]'));
  const fileData=JSON.stringify(mergedFiles);
  const recordData=recordsChanged?JSON.stringify(mergedRecords):null;
  const previousFiles=workspaceStorage.getItem(fileKey);
  try{
    if(recordsChanged)workspaceStorage.setItem(recordsKey,recordData);
    workspaceStorage.setItem(fileKey,fileData);
    if(workspaceStorage.getItem(fileKey)!==fileData || (recordsChanged && workspaceStorage.getItem(recordsKey)!==recordData))
      throw Error('The saved changes could not be verified. Refresh the workspace and check before retrying.');
  }catch(error){
    // Restore only our own writes. A newer value from another tab must survive.
    if(workspaceStorage.getItem(fileKey)===fileData && previousFiles!==fileData){
      if(previousFiles===null)workspaceStorage.removeItem(fileKey);
      else workspaceStorage.setItem(fileKey,previousFiles);
    }
    if(recordsChanged && workspaceStorage.getItem(recordsKey)===recordData){
      if(previousRecords===null)workspaceStorage.removeItem(recordsKey);
      else workspaceStorage.setItem(recordsKey,previousRecords);
    }
    throw error;
  }
  files=mergedFiles;workspaceRecords=mergedRecords;
}

(function (root) {
  // Extract verbatim statements. A proposal or a question about an approval
  // is not evidence that the group made a decision.
  const decisionPattern = /\b(?:decided|agreed|approved|chose|voted to|signed off on|settled on|we(?:['’]ll| will) go with|(?:is|was|are|were) confirmed)\b|^(?:final )?decision\s*[:–-]/i;
  const actionPattern = /\b(?:i|we)(?:['’]ll| will| am going to| are going to)\s+\w|\b(?:has committed to|will (?:send|review|share|update|prepare|draft|follow up|contact|check|schedule))\b|^(?:action(?: item)?|todo|to-do|owner|follow[- ]up)\s*[:–-]/i;
  const uncertain = /\b(?:not|never|no|might|could|maybe|whether|unless|if|pending|tentative(?:ly)?|proposed|awaiting|unconfirmed|hasn['’]t|haven['’]t|didn['’]t|wasn['’]t|isn['’]t|can['’]t|won['’]t|don['’]t|would|should)\b/i;
  const question = /[?？]|^(?:can|could|should|would|do|did|does|who|which|what|when|where|why|how|have we|has anyone|is (?:it|there|this)|are we|will (?:you|we))\b/i;
  function category(text){
    if(question.test(text))return 'Questions';
    const decision=text.replace(/\b(decided|agreed|voted) not to\b/i,'$1 to');
    if(!uncertain.test(decision)){
      if(decisionPattern.test(text))return 'Decisions';
      if(actionPattern.test(text))return 'Action items';
    }
    return 'Discussion';
  }

  function meetingTranscriptText(entries) {
    return (entries || []).map(entry => '[' + new Date(entry.at).toISOString() + '] ' + entry.name + ': ' + entry.text).join('\n');
  }

  function parseMeetingTranscript(text,multiline=false) {
    const rows=[];
    for(const line of String(text || '').split('\n')){
      const match = line.match(/^\[([^\]]+)\]\s+([^:]+):\s*(.*)$/);
      const at=match && Date.parse(match[1]);
      if(Number.isFinite(at))rows.push({at,name:match[2],text:match[3]});
      else if(multiline && rows.length)rows.at(-1).text+='\n'+line;
    }
    return rows;
  }

  function discussionEntries(entries,chat){
    const messages=Array.isArray(chat)?chat:parseMeetingTranscript(chat,true);
    return [...(entries||[]),...messages.map(line=>({...line,fromChat:true}))]
      .filter(line=>line.text?.trim()&&!line.scout&&!line.scoutSession&&!line.scoutPrompt&&line.type!=='caption-interim'&&
        line.id!=='scout'&&!(line.name==='Scout'&&!line.id)&&!/^\s*(?:@scout\b|(?:hey|hi|ok(?:ay)?)\s+scout\b)/i.test(line.text))
      .sort((a,b)=>a.at-b.at);
  }

  function meetingSummaryFacts(entries,chat){
    const rows=discussionEntries(entries,chat);
    const groups={Decisions:[],'Action items':[],Questions:[],Discussion:[]};
    const seen=new Set();
    for(const {name,text,fromChat,at} of rows){
      for(const part of text.trim().split(/\n+|(?<=[?!])\s+|(?<=\w\w\.)\s+(?=[A-Z])/)){
        const fact=part.trim();
        if(!fact||/^(?:hi|hello|thanks|ok|okay|yes|no|bye|test)[.!? ]*$/i.test(fact))continue;
        const key=(name||'')+'\n'+fact.toLowerCase().replace(/[.! ]+$/,'');
        if(seen.has(key))continue;
        seen.add(key);
        const label=(name||'Participant')+(fromChat?' (chat)':'');
        groups[category(fact)].push({label,text:fact,at,fromChat});
      }
    }
    return groups;
  }

  // Keep the original question in Notes when a later decision answers it.
  // Only match choice questions with an explicit subject, not a related
  // "who" or "how" question which may still require follow-up.
  function meetingFollowUps({Decisions,Questions}){
    const terms=text=>text.toLowerCase().replace(/\b(ship|release|launch|roll out)\b/g,'launch')
      .replace(/\b(should|could|can|will|we|the|is|was|are|has|been|do|our|to|on|by|for|this|next|today|tomorrow|\w+day)\b/g,' ')
      .match(/[\p{L}\p{N}]+/gu)||[];
    const choices=Decisions.map(item=>({at:item.at,words:new Set(terms(item.text))}));
    return Questions.filter(item=>{
      if(!/^(?:(?:should|can|could|will) we|has|is|was|are)\b/i.test(item.text))return true;
      const subject=terms(item.text);
      if(subject.length<2 && subject[0]!=='launch')return true;
      return !choices.some(d=>d.at>=item.at && subject.every(word=>d.words.has(word)));
    });
  }

  function meetingSummarySections(entries,notes,chat){
    const groups=meetingSummaryFacts(entries,chat);
    const sections=Object.entries(groups).filter(([,lines])=>lines.length)
      .map(([title,lines])=>[title,lines.map(line=>line.label+': '+line.text)]);
    if(groups.Discussion.length>8){
      const tail=sections.at(-1);
      tail[0]='Recent discussion';
      tail[1]=tail[1].slice(-8);
    }
    if(notes?.trim())sections.push(['Notes',[notes.trim()]]);
    return sections;
  }

  function summarizeMeetingTranscript(entries,notes,chat){
    const parts=['Meeting summary'];
    for(const [title,lines] of meetingSummarySections(entries,notes,chat)){
      parts.push('',title,lines.map(line=>title==='Notes'?line:'- '+line).join('\n'));
    }
    return parts.join('\n');
  }

  // Keep meeting content on this device. Use the browser's installed model
  // when available, with a source-only extract for browsers without one.
  async function meetingDiscussionPreview(saved) {
    const lines=discussionEntries(saved.transcriptLines?.length?saved.transcriptLines:parseMeetingTranscript(saved.transcript),
      saved.chatLines??saved.chat).map(line=>line.text);
    const points=[...new Set([...(saved.notes || '').split('\n'),...lines]
      .map(text=>text.trim()).filter(text=>text && !/^(hi|hey|hello|thanks|ok|okay|yes|no|bye|test)[.!? ]*$/i.test(text)))];
    if(!points.length)return '';
    const source=points.join('\n');
    if(root.Summarizer){
      let model;
      try{
        const options={type:'headline',format:'plain-text',length:'short'};
        if(await root.Summarizer.availability(options)==='available'){
          model=await root.Summarizer.create(options);
          const input=source.length>6000 ? source.slice(0,3000)+'\n…\n'+source.slice(-3000) : source;
          const result=await model.summarize(input,{signal:AbortSignal.timeout(15000)});
          if(result.trim())return result.replace(/\s+/g,' ').trim().slice(0,240);
        }
      }catch{}finally{model?.destroy();}
    }
    const decision=points.find(text=>category(text)==='Decisions');
    const action=points.find(text=>category(text)==='Action items');
    const topic=points.find(text=>text.length>=18) || points[0];
    const point=(decision || action || topic).replace(/\s+/g,' ').trim();
    const headline=point.replace(/^we (reviewed|discussed|approved|agreed|decided|planned|confirmed|finalized)\b/i,
      (_,verb)=>verb[0].toUpperCase()+verb.slice(1)).replace(/\.$/,'');
    return headline.length>64 ? headline.split(/ and (?=agreed|decided|confirmed|approved|planned)\b/i)[0].slice(0,240) : headline;
  }

  function meetingNoteBody({notes, transcript, entries, chat} = {}) {
    const lines = entries && entries.length ? entries : parseMeetingTranscript(transcript);
    const spoken = transcript || meetingTranscriptText(lines);
    return [
      summarizeMeetingTranscript(lines, notes || '',chat),
      '',
      'Transcript',
      spoken || 'No transcript',
      '',
      'Notes',
      notes && notes.trim() ? notes.trim() : 'No notes'
    ].join('\n');
  }

  function captionWords(text) {
    return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s']/gu,' ').replace(/\s+/g,' ').trim().split(' ').filter(Boolean);
  }

  function captionPhraseContinues(previous, next) {
    const before=String(previous || '').replace(/\s+/g,' ').trim();
    const after=String(next || '').replace(/\s+/g,' ').trim();
    if(!before || !after || after.length<before.length)return false;
    if(after===before)return true;
    if(!after.toLowerCase().startsWith(before.toLowerCase()))return false;
    const boundary=after.charAt(before.length);
    return !boundary || /[\s\p{P}]/u.test(boundary) || /[\s\p{P}]$/u.test(before);
  }

  function captionPhraseContains(full, part) {
    const haystack=captionWords(full), needle=captionWords(part);
    if(!needle.length || needle.length>haystack.length)return false;
    for(let index=0;index<=haystack.length-needle.length;index++){
      if(needle.every((word,offset)=>haystack[index+offset]===word))return true;
    }
    return false;
  }

  function transcriptRows(entry) {
    if(!entry.timing?.length)return [entry];
    return entry.timing.map(([start,at],index)=>({
      ...entry,at,text:entry.text.slice(start,entry.timing[index+1]?.[0]).trim(),
      translated:index===entry.timing.length-1 ? entry.translated : undefined
    }));
  }

  function recordingOffsetMs(at, recording) {
    if (!recording || !Number.isFinite(at) || !Number.isFinite(recording.startedAt)) return null;
    const offset = at - recording.startedAt;
    if (offset < 0) return null;
    if (Number.isFinite(recording.endedAt) && at > recording.endedAt + 1500) return null;
    return offset;
  }

  root.meetingDiscussionPreview = meetingDiscussionPreview;
  root.meetingTranscriptText = meetingTranscriptText;
  root.parseMeetingTranscript = parseMeetingTranscript;
  root.meetingSummaryFacts = meetingSummaryFacts;
  root.meetingFollowUps = meetingFollowUps;
  root.meetingSummarySections = meetingSummarySections;
  root.summarizeMeetingTranscript = summarizeMeetingTranscript;
  root.meetingNoteBody = meetingNoteBody;
  root.captionWords = captionWords;
  root.captionPhraseContinues = captionPhraseContinues;
  root.captionPhraseContains = captionPhraseContains;
  root.transcriptRows = transcriptRows;
  root.recordingOffsetMs = recordingOffsetMs;
})(typeof window !== 'undefined' ? window : globalThis);

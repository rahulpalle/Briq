(function (root) {
  const decisionPattern = /\b(decide|decided|decision|agreed|we'll go with|we will go with|ship|approved)\b/i;
  const actionPattern = /\b(action|todo|to-do|follow up|follow-up|i'll|i will|we'll|we will|assign|owner|need to|please)\b/i;

  function meetingTranscriptText(entries) {
    return (entries || []).map(entry => '[' + new Date(entry.at).toISOString() + '] ' + entry.name + ': ' + entry.text).join('\n');
  }

  function parseMeetingTranscript(text) {
    return String(text || '').split('\n').map(line => {
      const match = line.match(/^\[([^\]]+)\]\s+([^:]+):\s*(.*)$/);
      if (!match) return null;
      const at = Date.parse(match[1]);
      return Number.isFinite(at) ? {at, name: match[2], text: match[3]} : null;
    }).filter(Boolean);
  }

  function summarizeMeetingTranscript(entries, notes) {
    const lines = (entries || []).map(entry => entry.name + ': ' + entry.text);
    const decisions = lines.filter(line => decisionPattern.test(line));
    const actions = lines.filter(line => actionPattern.test(line));
    const questions = lines.filter(line => /\?\s*$/.test(line));
    const speakers = [...new Set((entries || []).map(entry => entry.name).filter(Boolean))];
    const parts = ['Meeting summary'];
    if (speakers.length) parts.push('Speakers: ' + speakers.join(', '));
    if (notes && notes.trim()) parts.push('', 'Notes', notes.trim());
    parts.push('', 'Decisions', decisions.length ? decisions.map(line => '- ' + line).join('\n') : '- None marked');
    parts.push('', 'Action items', actions.length ? actions.map(line => '- ' + line).join('\n') : '- None marked');
    if (questions.length) parts.push('', 'Questions', questions.map(line => '- ' + line).join('\n'));
    if (lines.length) parts.push('', 'Recent points', lines.slice(-8).map(line => '- ' + line).join('\n'));
    return parts.join('\n');
  }

  // Keep meeting content on this device. Use the browser's installed model
  // when available, with a source-only extract for browsers without one.
  async function meetingDiscussionPreview(saved) {
    const lines=(saved.transcriptLines?.length ? saved.transcriptLines : parseMeetingTranscript(saved.transcript))
      .map(line=>line.text);
    const chat=parseMeetingTranscript(saved.chat).map(line=>line.text);
    const points=[...new Set([...(saved.notes || '').split('\n'),...lines,...chat]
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
    const decision=points.find(text=>decisionPattern.test(text));
    const action=points.find(text=>actionPattern.test(text) && text!==decision);
    const topic=points.find(text=>text.length>=18) || points[0];
    const point=(decision || action || topic).replace(/\s+/g,' ').trim();
    const headline=point.replace(/^we (reviewed|discussed|approved|agreed|decided|planned|confirmed|finalized)\b/i,
      (_,verb)=>verb[0].toUpperCase()+verb.slice(1)).replace(/\.$/,'');
    return headline.length>64 ? headline.split(/ and (?=agreed|decided|confirmed|approved|planned)\b/i)[0].slice(0,240) : headline;
  }

  function meetingNoteBody({notes, transcript, entries} = {}) {
    const lines = entries && entries.length ? entries : parseMeetingTranscript(transcript);
    const spoken = transcript || meetingTranscriptText(lines);
    return [
      summarizeMeetingTranscript(lines, notes || ''),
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
  root.summarizeMeetingTranscript = summarizeMeetingTranscript;
  root.meetingNoteBody = meetingNoteBody;
  root.captionWords = captionWords;
  root.captionPhraseContinues = captionPhraseContinues;
  root.captionPhraseContains = captionPhraseContains;
  root.transcriptRows = transcriptRows;
  root.recordingOffsetMs = recordingOffsetMs;
})(typeof window !== 'undefined' ? window : globalThis);

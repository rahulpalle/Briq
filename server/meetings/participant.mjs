import {randomUUID} from 'node:crypto';
import {answerMeetingQuestion,meetingCalculation} from './meeting-ask.mjs';

const stop=/^(?:hey\s+)?(?:scout[, ]+)?(?:please )?(?:stop(?: talking| speaking)?|quiet|pause|hold on|be quiet)[.! ]*$/i;
const wake=/^hey[\s,!.:-]+scout\b[,.:!?\s-]*/i;
const action=/^(?:please |can you |could you |would you )*(?:add|remind|create|make|schedule|send|email|draft|research|build|find|search|generate|assign|book|write|prepare|graph|plot)\b/i;
const decision=/\b(?:decided|agreed|approved|confirmed|settled on|we.ll go with|decision)\b/i;
const task=/\b(?:will|i.ll|please|needs? to|follow up|action item|by (?:tomorrow|monday|tuesday|wednesday|thursday|friday))\b/i;
const clip=(text,n=500)=>text.length>n?text.slice(0,n-1)+'…':text;
export function recap(lines){
  const format=a=>a.slice(-30).map(e=>e.name+' · '+clip(e.text,320));
  return {highlights:format(lines.slice(-5)),decisions:format(lines.filter(e=>decision.test(e.text))),tasks:format(lines.filter(e=>task.test(e.text)&&!e.text.trim().endsWith('?')))};
}
export function participantService({broadcast,deliver,shareEntry,apiKey,askModel,transcribeFetch,voice}){
  // Generate one room-scoped reply. Local meeting previews supply their own voice.
  if(!voice&&apiKey&&transcribeFetch)voice=async(text,signal)=>{
    const res=await transcribeFetch('https://api.openai.com/v1/audio/speech',{
      method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({model:'gpt-4o-mini-tts',voice:'alloy',input:text,response_format:'wav'}),
      signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])
    });
    if(!res.ok)return;
    const wav=Buffer.from(await res.arrayBuffer());
    if(wav.length>44&&wav.toString('ascii',0,4)==='RIFF'&&wav.toString('ascii',8,12)==='WAVE')return wav;
  };
  const rooms=new WeakMap();
  function state(room){
    const s=rooms.get(room);
    return s?{id:s.id,mode:s.mode,muted:s.muted,thinking:s.thinking,sharing:[...s.sharing],version:s.version,listening:[...s.sharing].some(id=>room.get(id)?.state.audio)}:null;
  }
  function publish(room){broadcast(room,null,{type:'scout-state',value:state(room)});}
  function cancel(room,s){
    clearTimeout(s.timer);
    s.pending=null;
    s.version++;
    s.thinking=false;
    s.audio=null;
    s.controller?.abort();
    broadcast(room,null,{type:'scout-stop',id:s.id});
  }
  function remove(room){
    const s=rooms.get(room);
    if(!s)return;
    cancel(room,s);
    broadcast(room,null,{type:'scout-recap',recap:recap(lines(room,s))});
    rooms.delete(room);
    publish(room);
  }
  function revoke(peer,s){
    s.sharing.delete(peer.id);
    if(s.pending?.who===peer.id)cancel(peer.room,s);
    if(s.requestedBy===peer.id&&s.thinking)cancel(peer.room,s);
  }
  function left(peer){
    for(const e of peer.room.chat||[]){
      if(e.draft?.status==='Working'&&e.draft.actor===peer.id)
        updateDraft(peer,{messageId:e.messageId,revision:e.draft.revision,change:'finish',result:'Unconfirmed'});
    }
    const s=rooms.get(peer.room);
    if(!s)return;
    if(peer.room.host===peer.id)return remove(peer.room);
    if(s.sharing.has(peer.id)){revoke(peer,s);publish(peer.room);}
  }
  function message(room,text,report){
    shareEntry(room,'chat',100,{type:'chat',id:'scout',name:'Scout',scout:true,report,text:clip(text,3950),at:Date.now()});
  }
  function lines(room,s){
    const ordered=[...new Set([...s.important,...(room.chat||[]).filter(e=>!e.scout&&!e.scoutPrompt),...s.speech])].sort((a,b)=>a.at-b.at);
    const recent=ordered.slice(-150);
    return [...s.important.filter(e=>!recent.includes(e)),...recent];
  }
  function retain(room,entry){
    const s=rooms.get(room);
    if(!s||entry.scout||entry.scoutPrompt)return;
    if(entry.key)s.important=s.important.filter(e=>e.key!==entry.key);
    if(decision.test(entry.text)||task.test(entry.text))s.important=[...s.important.slice(-59),entry];
  }
  function fallback(question,entries){
    const r=recap(entries);
    if(/^(?:hi|hello|hey|are you there)[!? .]*$/i.test(question))return 'I’m here. Ask me about the discussion or the next steps.';
    const words=question.toLowerCase().match(/[a-z]{4,}/g)||[];
    const relevant=entries.filter(e=>words.some(w=>e.text.toLowerCase().includes(w)));
    const selected=/action|task|next step|follow.up/i.test(question)?r.tasks:
      /decid|decision|agree/i.test(question)?r.decisions:
      /recap|summari|summary|meeting|discuss|catch me up|miss/i.test(question)?r.highlights:
      relevant.slice(-3).map(e=>e.name+' · '+e.text);
    return selected.length?clip(selected.join('\n'),850):'I couldn’t find that in the shared discussion. Try asking about a specific topic or sharing more context.';
  }
  function review(room,peer,question,entries){
    const email=/\b(?:e-?mail|mail)\b|^(?:please )?send .*@/i.test(question)&&
      !/^(?:create|make|schedule|assign) (?:an? )?(task|event|reminder)\b/i.test(question);
    shareEntry(room,'chat',100,{type:'chat',id:'scout',name:'Scout',scout:true,at:Date.now(),
      text:email?'Email draft':'Workspace draft',
      draft:{question,email,recap:recap(entries),author:peer?.id,revision:0,fields:{},status:'Draft'}});
  }
  // Keep only public draft fields in room history. Account and folder choices stay on-device.
  const editable=new Set(['to','title','body','assignee','due','priority','date','start','end','location','guests','repeat','reminder']);
  function updateDraft(peer,{messageId,revision,change,fields,result,kind}){
    const entry=peer.room.chat?.find(e=>e.messageId===messageId&&e.draft);
    if(!entry)return {error:'This draft is no longer in the meeting.'};
    const d=entry.draft;
    if(revision!==d.revision)return {conflict:true,draft:d};
    if(change==='finish'){
      if(d.status!=='Working'||d.actor!==peer.id||!['Draft','Sent','Created','Unconfirmed'].includes(result))
        return {error:'This action belongs to another participant.'};
      d.status=result;
      if(result==='Draft')delete d.actor;
    }else{
      if(d.status!=='Draft')return {conflict:true,draft:d};
      if(change==='claim'){d.actor=peer.id;d.status='Working';}
      else if(change==='convert'&&!d.kind&&!d.email&&['email','task','event','doc','sheet','slide','chart','note','message'].includes(kind))d.kind=kind;
      else if(change==='cancel')d.status='Cancelled';
      else if(change==='edit'&&fields&&typeof fields==='object'&&!Array.isArray(fields)){
        const patch=Object.entries(fields);
        if(!patch.length||patch.some(([k,v])=>!editable.has(k)||typeof v!=='string'||v.length>(k==='body'?30000:2000)))
          return {error:'Invalid draft fields or draft too long.'};
        Object.assign(d.fields,fields);
      }else return {error:'Invalid draft update.'};
    }
    d.revision++;
    broadcast(peer.room,null,{type:'scout-draft',messageId,draft:d});
    return {draft:d};
  }
  async function respond(room,s,question,spoken){
    if(rooms.get(room)!==s)return;
    cancel(room,s);
    const version=s.version;
    const current=()=>s.version===version&&rooms.get(room)===s;
    const abort=new AbortController();
    s.controller=abort;
    s.thinking=true;
    publish(room);
    try{
      const entries=lines(room,s);
      if(room.notes?.text)entries.push({name:'Shared notes',text:room.notes.text});
      // A short follow-up belongs to the last speaker, never a different attendee.
      const history=s.lastAnsweredBy===s.requestedBy?s.history:[];
      const computed=meetingCalculation(question,history);
      let answer,report;
      if(computed!==undefined){
        answer=computed;
      }else if(!/^(?:please )?(?:create|draft|make|build|generate)\b/i.test(question)&&!/\b(?:sheet|spreadsheet|document|slides?|email)\b/i.test(question)&&/\b(?:chart|graph|table|csv)\b/i.test(question)&&/\b(?:meeting|decisions?|action items?|tasks?|next steps|discussion)\b/i.test(question)){
        const r=recap(entries);
        const chart=/\b(?:chart|graph)\b/i.test(question);
        const rows=[...r.decisions.map(t=>['Decision',t]),...r.tasks.map(t=>['Action',t])];
        if(rows.length){
          report={chart,rows};
          answer=chart?'Decisions and actions by speaker':'Meeting decisions and actions';
        }else answer='No decisions or action items captured yet.';
      }else if(action.test(question)){
        review(room,room.get(s.requestedBy),question,entries);
        return;
      }else if(apiKey&&entries.length){
        try{
          const deadline=AbortSignal.any([abort.signal,AbortSignal.timeout(6000)]);
          answer=await answerMeetingQuestion({apiKey,model:askModel,question:clip(question),history,
            transcript:entries,fetchImpl:(url,init)=>transcribeFetch(url,{...init,signal:AbortSignal.any([init.signal,deadline])})});
        }catch{ /* An extractive answer remains available without the provider. */ }
      }
      if(!current())return;
      answer=answer||fallback(question,entries);
      s.lastAnsweredBy=s.requestedBy;
      s.history=[...history,{role:'user',content:question},{role:'assistant',content:answer}].slice(-8);
      message(room,answer,report);
      if(!spoken||s.muted)return;
      const text=clip(answer,550);
      const token=randomUUID();
      let bytes;
      try{bytes=await voice?.(text,abort.signal);}catch{}
      if(!current()||s.muted)return;
      // Let another speaker finish. Stale answers remain available in chat.
      const deadline=Date.now()+8000;
      while(current()&&Date.now()<s.quietAfter){
        if(Date.now()>=deadline)return;
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      if(!current()||s.muted)return;
      s.audio={token,bytes,text,echoUntil:Date.now()+(bytes?.length/44.1||text.length*75)+1200,until:Date.now()+60000};
      broadcast(room,null,{type:'scout-audio',id:s.id,version,token,text,wav:!!bytes});
    }finally{if(current()){s.thinking=false;publish(room);}}
  }
  function ask(room,s,q,spoken,who){
    if(stop.test(q)){cancel(room,s);publish(room);return;}
    const now=Date.now();
    s.turns=s.turns.filter(t=>now-t<60000);
    if(s.turns.length>=12){message(room,'Please wait a moment before asking again.');return;}
    s.requestedBy=who;s.turns.push(now);
    void respond(room,s,q,spoken).catch(()=>{});
  }
  function settle(room,s){
    clearTimeout(s.timer);
    if(!s.pending?.text)return;
    s.timer=setTimeout(()=>{
      if(rooms.get(room)!==s||!s.pending)return;
      const {who,text}=s.pending;
      s.pending=null;
      if(!s.sharing.has(who)||!room.get(who)?.state.audio)return;
      ask(room,s,text,true,who);
    },Math.max(0,s.quietAfter-Date.now()));
  }
  function caption(peer,entry,data){
    const room=peer.room,s=rooms.get(room);
    if(!s||!peer.state.audio||!s.sharing.has(peer.id)||data.participant!==s.id)return;
    const text=entry.text.trim(),now=Date.now(),direct=wake.test(text);
    const q=text.replace(wake,'').trim();
    if(direct&&stop.test(q)){cancel(room,s);publish(room);return;}
    const interim=entry.type==='caption-interim';
    const key=peer.id+':'+(data.utterance||entry.at);
    if(!interim&&s.lastKey===key&&s.lastText===text)return;
    const speaking=s.audio?.echoUntil>now;
    if(speaking&&text.length>3){
      const normalize=t=>t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      if(normalize(text)&&normalize(s.audio.text).includes(normalize(text)))return;
    }
    if(speaking||(direct&&s.thinking)){cancel(room,s);publish(room);}
    s.quietAfter=now+(interim?1800:800);
    if(interim){settle(room,s);return;}
    s.lastKey=key;s.lastText=text;
    const continuing=s.pending?.who===peer.id&&s.pending.until>now;
    if(direct||continuing){
      const previous=continuing&&!direct&&s.pending.key!==key?s.pending.text:'';
      s.pending={who:peer.id,key,text:clip([previous,q].filter(Boolean).join(' ')),until:now+(q?2000:8000)};
    }else{
      s.speech=s.speech.filter(e=>e.key!==key).slice(-149);
      const item={key,name:peer.name,text,at:entry.at};
      s.speech.push(item);retain(room,item);
    }
    settle(room,s);
  }
  function command(peer,data){
    const room=peer.room,host=room.host===peer.id;
    let s=rooms.get(room);
    const {op}=data;
    if(op==='draft')return updateDraft(peer,data);
    if(op==='chat-only'&&!s&&typeof data.question==='string'&&data.question.trim()){
      const question=clip(data.question.trim());
      const entries=[...(room.chat||[]).filter(e=>!e.scout&&!e.scoutPrompt),...(room.transcript||[]).filter(e=>e.type==='caption')].sort((a,b)=>a.at-b.at);
      if(room.notes?.text)entries.push({name:'Shared notes',text:room.notes.text});
      shareEntry(room,'chat',100,{type:'chat',id:peer.id,name:peer.name,text:'@Scout '+question,at:Date.now(),scoutPrompt:true});
      const computed=meetingCalculation(question);
      if(computed!==undefined)message(room,computed);
      else if(action.test(question))review(room,peer,question,entries);
      else message(room,fallback(question,entries));
      return {};
    }
    if(op==='invite'&&s)return {value:state(room)};
    if(op==='invite'&&!host){
      const owner=room.get(room.host);
      if(!owner)return {error:'The host is unavailable. Try again when they return.'};
      if(!peer.lastInvite||Date.now()-peer.lastInvite>15000){
        peer.lastInvite=Date.now();
        deliver(owner,{type:'scout-request',name:peer.name});
      }
      return {requested:!s};
    }
    if(op==='invite'&&host&&!s){
      s={id:randomUUID(),mode:'On demand',sharing:new Set([...room.keys()].filter(id=>!room.get(id).scoutPaused)),muted:false,thinking:false,speech:[],important:[],history:[],turns:[],version:0,quietAfter:0};
      for(const member of room.values())delete member.lastInvite;
      rooms.set(room,s);
      publish(room);
      return {value:state(room)};
    }
    if(!s||data.id!==s.id)return {error:'Scout is no longer in this meeting.'};
    if(op==='consent'){
      peer.scoutPaused=data.enabled!==true;
      if(data.enabled===true)s.sharing.add(peer.id);
      else revoke(peer,s);
    }else if(op==='stop')cancel(room,s);
    else if(op==='ask'&&typeof data.question==='string'&&data.question.trim()){
      const question=clip(data.question.trim());
      shareEntry(room,'chat',100,{type:'chat',id:peer.id,name:peer.name,text:'@Scout '+question,at:Date.now(),scoutPrompt:true});
      ask(room,s,question,false,peer.id);
      return {};
    }else if(!host)return {error:'Only the host can change Scout’s participation.'};
    else if(op==='remove'){remove(room);return {};}
    else if(op==='mute'){s.muted=!!data.enabled;cancel(room,s);}
    else return {error:'Unknown Scout control.'};
    publish(room);
    return {value:state(room)};
  }
  return {state,command,caption,left,remove,retain,
    joined:peer=>rooms.get(peer.room)?.sharing.add(peer.id),
    muted(peer){
      const s=rooms.get(peer.room);
      if(s?.pending?.who===peer.id){clearTimeout(s.timer);s.pending=null;}
    },
    consent:peer=>rooms.get(peer.room)?.sharing.has(peer.id),
    audio:(room,id)=>{const a=rooms.get(room)?.audio;return a?.until>Date.now()&&a.token===id?a.bytes:null;},
    summary:room=>rooms.has(room)?recap(lines(room,rooms.get(room))):null};
}

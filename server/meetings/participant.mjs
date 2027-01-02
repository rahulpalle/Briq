import artifacts from '../../src/features/meetings/scout-artifacts.js';
import {rememberScoutArtifact} from './meeting-archive.mjs';
import {designRequest,designProcess} from './process-visual.mjs';
import {automaticVisual,conversationalCue,acknowledgement} from './visual-director.mjs';
import {sourceRequest,fetchVisual,sourceFormat,publicSlideRequest} from './web-visual.mjs';
import {questions,interpretBoard,visualPhrase} from './conversation-visual.mjs';
import {statuses,examples} from './visual-board.mjs';
import scoutCatalog from '../../src/features/scout/scout-catalog.js';
import scoutUtilities from '../../src/features/scout/scout-utilities.js';
import scoutMath from '../../src/features/scout/scout-math.js';
import scoutFormat from '../../src/features/scout/scout-format.js';
import scoutEvidence from '../../src/features/scout/scout-evidence.js';
import {randomUUID} from 'node:crypto';
import {answerMeetingQuestion,meetingCalculation,meetingAnswerTimeoutMs} from './meeting-ask.mjs';
import {changeStage,describeStage,stageCommand,stageInsight} from './scout-stage.mjs';
import {projectVisual,visualRequest,suggestion,visualInsight,visualEntries} from './live-visual.mjs';
import {roomIntent,presentationIntent} from './scout-room.mjs';

const stop=/^(?:hey\s+)?(?:scout[, ]+)?(?:please )?(?:stop(?: talking| speaking)?|quiet|pause|hold on|be quiet)[.! ]*$/i;
const wake=/^hey[\s,!.:-]+(?:scout|briq)\b[,.:!?\s-]*/i;
const action=/^(?:please |can you |could you |would you )*(?:(?:add|create|make|draft|generate|write|prepare)\b.*\b(?:task|note|reminder|event|calendar|appointment|meeting|doc|document|sheet|spreadsheet|slides?|deck|presentation|message|chart|graph|e-?mail|mail)\b|(?:remind|schedule|send|email|assign|book|graph|plot)\b)/i;
const decision=/\b(?:decided|agreed|approved|confirmed|settled on|we.ll go with|decision)\b/i;
const task=/\b(?:will|i.ll|please|needs? to|follow up|action item|by (?:tomorrow|monday|tuesday|wednesday|thursday|friday))\b/i;
const clip=(text,n=500)=>text.length>n?text.slice(0,n-1)+'…':text;
export function recap(lines){
  const format=a=>a.slice(-30).map(e=>e.name+' · '+clip(e.text,320));
  return {highlights:format(lines.slice(-5)),decisions:format(lines.filter(e=>decision.test(e.text))),tasks:format(lines.filter(e=>task.test(e.text)&&!e.text.trim().endsWith('?')))};
}
export function participantService({broadcast,deliver,shareEntry,apiKey,askModel,askShared,transcribeFetch,voice,visualFetch}){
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
    return s?{id:s.id,visual:s.visual,suggestion:s.suggestion,stage:s.stage,stageRevision:s.stageRevision,mode:s.mode,muted:s.muted,thinking:s.thinking,work:s.work,lookup:s.lookup,sharing:[...s.sharing],version:s.version,listening:[...s.sharing].some(id=>room.get(id)?.state.audio)}:null;
  }
  function publish(room){broadcast(room,null,{type:'scout-state',value:state(room)});}
  function clearPending(s,id){
    clearTimeout(s.pending.get(id)?.timer);
    s.pending.delete(id);
    s.queue=s.queue.filter(turn=>turn.who!==id);
  }
  function cancel(room,s,all=true){
    clearTimeout(s.drain);
    if(all){
      clearTimeout(s.autoTimer);
      stopData(s);
      if(s.visual?.loading)s.visual=s.spec=null;
      s.interpretation?.abort();
      for(const id of s.pending.keys())clearPending(s,id);
      s.queue=[];
      for(const peer of room.values())delete peer.scoutReview;
    }
    s.version++;
    s.thinking=false;
    s.work=null;
    s.audio=null;
    s.controller?.abort();
    broadcast(room,null,{type:'scout-stop',id:s.id,clearReview:all});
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
    s.recent=s.recent.filter(e=>!e.key||e.id!==peer.id);
    clearTimeout(s.autoTimer);
    delete peer.scoutReview;
    clearPending(s,peer.id);
    s.histories.delete(peer.id);
    if(s.requestedBy===peer.id&&(s.thinking||s.audio)){
      cancel(peer.room,s,false);
      nextTurn(peer.room,s);
    }
  }
  function left(peer){
    peer.scoutQuestion?.abort();
    delete peer.scoutReview;
    for(const e of peer.room.chat||[]){
      if(e.draft?.status==='Working'&&e.draft.actor===peer.id)
        updateDraft(peer,{messageId:e.messageId,revision:e.draft.revision,change:'finish',result:'Unconfirmed'});
    }
    const s=rooms.get(peer.room);
    if(!s)return;
    if(peer.room.host===peer.id)return remove(peer.room);
    revoke(peer,s);publish(peer.room);
  }
  // Room activity contains only shared actions. Never serialize prompts,
  // transcript context, account scopes or private tool parameters here.
  function completed(work){
    if(!work)return;
    const ms=Math.max(0,Date.now()-work.started);
    if(ms<3000&&work.steps[0].label==='Thinking')return;
    return {ms,steps:work.steps.map(step=>({...step,status:step.status||'done'}))};
  }
  function message(room,text,report,worklog,question){
    // Bound each transport entry, but let clients typeset a whole response.
    // Send a formatting flag only, never the original speaker's prompt.
    const answerId=text.length>3950?randomUUID():undefined;
    const literal=question&&scoutFormat.exact(question);
    const characters=Array.from(text);
    let offset=0;
    for(let i=0;i<characters.length;){
      let end=i,size=0;
      while(end<characters.length&&(size+=characters[end].length)<=3950)end++;
      const chunk=characters.slice(i,end).join('');
      shareEntry(room,'chat',100,{type:'chat',id:'scout',name:'Scout',scout:true,report:i?undefined:report,
        ...(!i&&worklog?{worklog}:{}),...(literal?{literal:true}:{}),
        ...(answerId?{answerId,offset}:{}),text:chunk,at:Date.now()});
      offset+=chunk.length;
      i=end;
    }
  }
  function lines(room,s){
    const ordered=[...new Set([...s.important,...(room.chat||[]).filter(e=>!e.scout&&!e.scoutPrompt),...s.speech])].sort((a,b)=>a.at-b.at);
    const recent=ordered.slice(-150);
    return [...s.important.filter(e=>!recent.includes(e)),...recent];
  }
  function stopData(s){
    clearTimeout(s.refreshTimer);
    s.lookup=null;
    s.loading?.abort();
    s.loading=null;
  }
  function closeVisual(room,s){
    clearTimeout(s.autoTimer);
    s.interpretation?.abort();
    stopData(s);
    s.visual=s.spec=s.suggestion=null;
    s.recent=[];
    publish(room);
  }
  function meetingSearch(s,onSearchActivity){
    if(s.personalSearch)return s.personalSearch;
    if(s.model!=='local'&&askShared?.search)return (query,signal,subject)=>askShared.search(query,signal,s.model,subject,onSearchActivity);
  }
  function scheduleSource(room,s,spec){
    clearTimeout(s.refreshTimer);
    const watching=spec.rechecks>0;
    const interval=watching?60000:spec.plan.interval;
    if(!interval||s.loading)return;
    s.refreshTimer=setTimeout(()=>{
      if(s.spec!==spec||s.stage||rooms.get(room)!==s)return;
      if(watching)spec.rechecks--;
      updateSource(room,s,spec);
    },interval);
    s.refreshTimer.unref?.();
  }
  function updateSource(room,s,spec){
    if(rooms.get(room)!==s||s.spec!==spec||s.stage||s.loading)return;
    clearTimeout(s.refreshTimer);
    const controller=s.loading=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(spec.plan.kind==='search'?52000:11000)]);
    const current=()=>!controller.signal.aborted&&rooms.get(room)===s&&s.spec===spec&&!s.stage;
    const web=spec.plan.kind==='search';
    const started=Date.now();
    const queries=web?[clip(spec.plan.subject,400)]:[];
    s.lookup={started,steps:[{label:web?'Searching the web':'Checking public sources',queries}]};
    const search=meetingSearch(s,event=>{
      if(!current()||signal.aborted||!s.lookup||!web)return;
      // Only shared, isolated public research reports provider queries.
      // Public links remain subject to the chart's citation checks.
      if(event.kind==='search'){
        const query=clip(event.query.replace(/\s+/g,' ').trim(),400);
        if(!query||queries.includes(query)||queries.length>=12)return;
        queries.push(query);
      }else if(event.kind==='checked'){
        s.lookup.check={label:event.label,status:event.failed?'failed':'done'};
        s.lookup.steps.push(s.lookup.check);
      }else if(event.kind==='read'){
        s.lookup.steps=[{label:'Searched the web',queries,status:'done'},
          {label:'Reading web results',detail:event.opened+(event.opened===1?' page opened':' pages opened')}];
      }else return;
      publish(room);
    });
    publish(room);
    void fetchVisual(spec.plan,{signal,fetchPage:visualFetch,search}).then(view=>{
      if(!current())return;
      spec.lookup={ms:Date.now()-started,steps:[{label:web?'Searched the web':'Checked public sources',queries,status:'done'}]};
      if(s.lookup.steps[1]?.detail)spec.lookup.steps.push({label:'Reviewed web results',status:'done',detail:s.lookup.steps[1].detail});
      if(s.lookup.check)spec.lookup.steps.push(s.lookup.check);
      s.lookup=null;
      spec.snapshot=view;
      view=sourceFormat(view,spec.plan,spec.display)||view;
      showVisual(room,s,spec,{...view,automatic:spec.automatic},s.visual.id);
      const request=spec.presentation;
      delete spec.presentation;
      if(request&&room.get(room.host)===request.peer&&request.peer.scoutLookup===request.token&&
        (!request.spoken||s.sharing.has(room.host)&&request.peer.state.audio)){
        offer(request.peer,s,{kind:'present',host:true,deck:true,format:'slides',useVisual:true,
          visualRevision:s.visual.revision,command:'Turn these public results into slides'},request.spoken);
      }
    }).catch(()=>{
      if(!current())return;
      s.lookup=null;
      spec.lookup={ms:Date.now()-started,steps:[{label:web?'Web search':'Source check',queries,status:'failed'}]};
      // Do not incur further model calls after an unsuccessful update.
      delete spec.presentation;
      spec.rechecks=0;
      const failure=spec.plan.kind==='search'?
        (search?'No verified results. Try a specific public source.':'Connect a Scout Chat model for a broader web search.'):
        spec.plan.kind==='feed'?'I couldn’t read a public table. Try a public CSV or JSON link.':
        'The data source is unavailable. Try refreshing.';
      const view=s.visual.sources?{...s.visual,stale:true}:{...s.visual,loading:false,example:failure};
      showVisual(room,s,spec,view,s.visual.id);
    }).finally(()=>{
      if(!current())return;
      s.loading=null;
      scheduleSource(room,s,spec);
    });
  }
  function requestSource(peer,s,plan,automatic,presentation){
    const room=peer.room,now=Date.now();
    if(s.stage)return false;
    s.webTurns=(s.webTurns||[]).filter(t=>now-t<60000);
    const previous=s.spec?.plan;
    const same=previous?.kind===plan.kind&&(plan.kind==='search'?
      plan.subject.toLowerCase()===previous.subject.toLowerCase()&&plan.style===previous.style:
      JSON.stringify(plan)===JSON.stringify(previous));
    if(same&&s.loading){
      if(presentation)s.spec.presentation=presentation;
      return true;
    }
    if(s.webTurns.length>=8){
      if(!automatic)deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'Please wait a moment before another lookup.'});
      return true;
    }
    s.webTurns.push(now);
    const spec=same?s.spec:{kind:'external',plan,names:[],automatic};
    spec.presentation=presentation;
    if(!same){
      s.recent=[];
      const loading={kind:'canvas',style:'pending',title:plan.title,columns:[],rows:[],example:'Checking public sources…',loading:true,automatic};
      showVisual(room,s,spec,loading,plan.continuation||automatic&&s.visual?.automatic?s.visual?.id:undefined);
    }
    updateSource(room,s,spec);
    return true;
  }
  function activeEvidence(room,s){
    // After a format change keep following the same topic, even if earlier
    // parts of the meeting contained similar figures.
    if(s.spec?.since!=null)return visualEntries(s.spec.automatic?s.recent:lines(room,s)).filter(e=>e.at>=s.spec.since);
    return visualEntries(lines(room,s));
  }
  function automaticTurn(room,s,entry){
    if(s.stage||s.paused||!entry.id||!visualEntries([entry]).length)return;
    const peer=room.get(entry.id);
    if(!peer||entry.key&&!s.sharing.has(entry.id))return;
    if(acknowledgement.test(entry.text.trim())&&!s.recent.some(e=>entry.key&&e.key===entry.key))return;
    const cue=conversationalCue(entry.text,s.visual);
    const source=sourceRequest(entry.text,s.spec?.plan,visualEntries(s.recent),false,!!meetingSearch(s));
    if(!cue&&!source){
      if(entry.key)s.recent=s.recent.filter(e=>e.key!==entry.key);
      s.recent=[...s.recent.slice(-15),entry];
    }
    clearTimeout(s.autoTimer);
    s.autoTimer=setTimeout(()=>{
      if(rooms.get(room)!==s||s.paused||s.stage||!room.has(peer.id)||s.pending.size||s.thinking||
        entry.key&&(!s.sharing.has(peer.id)||!peer.state.audio))return;
      if(source)return requestSource(peer,s,source,true);
      if(cue){
        // A format change should use the active discussion, including after Close for all.
        const evidence=activeEvidence(room,s).filter(e=>e!==entry);
        visualTurn(peer,s,cue,evidence);
        return;
      }
      if(s.visual&&(!s.visual.automatic||s.visual.loading))return;
      const recent=visualEntries(s.recent);
      const next=automaticVisual(recent,recap(recent));
      if(next&&JSON.stringify(next.view)!==s.projection)showVisual(room,s,next.spec,next.view,s.visual?.id);
    },cue||source?180:650);
    s.autoTimer.unref?.();
  }
  function retain(room,entry){
    if(room.archiveRun&&entry.scout){
      if(entry.draft)rememberScoutArtifact(room,artifacts.draft(entry));
      if(entry.report&&!entry.report.visualId)rememberScoutArtifact(room,artifacts.report(entry.report,entry.messageId));
    }
    const s=rooms.get(room);
    if(!s||entry.scout||entry.scoutPrompt)return;
    automaticTurn(room,s,entry);
    // Chat is appended immediately after retain. Coalesce edits before rendering.
    if(!s.visualTimer)s.visualTimer=setTimeout(()=>{
      s.visualTimer=null;
      if(rooms.get(room)!==s||s.stage)return;
      const entries=visualEntries(lines(room,s)),summary=recap(entries);
      if(s.visual){
        if(['external','proposal'].includes(s.spec.kind))return;
        const evidence=s.spec.since!=null?activeEvidence(room,s):entries;
        const next=projectVisual(s.spec,evidence,s.spec.since!=null?recap(evidence):summary);
        if(next&&s.spec.automatic)next.automatic=true;
        if(!next){s.visual=s.spec=null;publish(room);}
        else if(JSON.stringify(next)!==s.projection)showVisual(room,s,s.spec,next,s.visual.id);
      }else{
        const hint=suggestion(entries,summary);
        if(hint!==s.suggestion){s.suggestion=hint;publish(room);}
      }
    },120);
    if(entry.key)s.important=s.important.filter(e=>e.key!==entry.key);
    if(decision.test(entry.text)||task.test(entry.text))s.important=[...s.important.slice(-59),entry];
  }
  function fallback(question,entries){
    const r=recap(entries);
    if(/^(?:hi|hello|hey|are you there)[!? .]*$/i.test(question))return 'I’m here. Ask me about the discussion or the next steps.';
    if(entries.length>5&&/\b(?:recap|summari[sz]e|summary|catch me up|highlights)\b/i.test(question)&&
       !/\b(?:action|task|decision|next step|follow.up)\b/i.test(question)){
      const lines=scoutEvidence.highlights(entries,question);
      if(lines)return 'From the shared discussion\n'+clip(lines,850);
    }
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
      if(change==='edit'||change==='claim'){
        if(change==='edit'||fields!==undefined){
          if(!fields||typeof fields!=='object'||Array.isArray(fields))return {error:'Invalid draft fields.'};
          const patch=Object.entries(fields);
          if(!patch.length||patch.some(([k,v])=>!editable.has(k)||typeof v!=='string'||v.length>(k==='body'?30000:2000)))
            return {error:'Invalid draft fields or draft too long.'};
          Object.assign(d.fields,fields);
        }
        if(change==='claim'){d.actor=peer.id;d.status='Working';}
      }else if(change==='convert'&&!d.kind&&!d.email&&['email','task','event','doc','sheet','slide','chart','note','message'].includes(kind))d.kind=kind;
      else if(change==='cancel')d.status='Cancelled';
      else return {error:'Invalid draft update.'};
    }
    d.revision++;
    if(peer.room.archiveRun)rememberScoutArtifact(peer.room,artifacts.draft(entry),messageId);
    broadcast(peer.room,null,{type:'scout-draft',messageId,draft:d});
    return {draft:d};
  }
  async function speak(room,s,text,abort,current,version){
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
  }
  function present(peer,s,data){
    const room=peer.room;
    if(room.host!==peer.id)return {error:'Only the host can control the shared presentation.'};
    if(data.revision!==s.stageRevision)return {error:'The presentation changed. Review the current version.'};
    let next;
    try{next=changeStage(s.stage,data);}catch(error){return {error:error.message};}
    // Bind edits to the current stage only, never an arbitrary client file ID.
    if(data.action==='start'&&data.editing){
      if(data.editing!==s.stage?.id)return {error:'The presentation changed. Review the current version.'};
      next.id=s.stage.id;
    }
    const now=Date.now();
    s.stageTurns=(s.stageTurns||[]).filter(t=>now-t<60000);
    if(s.stageTurns.length>=120)return {error:'Please slow down and try again.'};
    s.stageTurns.push(now);
    // Only capture the validated shared view. Navigation and narration
    // must not generate additional artifacts.
    if(next&&room.archiveRun&&['start','refresh','style'].includes(data.action))
      rememberScoutArtifact(room,artifacts.presentation(next));
    cancel(room,s,false);
    if(next){
      clearTimeout(s.autoTimer);stopData(s);s.recent=[];
      s.interpretation?.abort();s.visual=s.spec=s.suggestion=null;
    }
    s.stage=next;
    s.stageRevision++;
    const explain=next&&!s.muted&&(data.action==='explain'||next.narrate&&
      (data.action==='start'||data.action==='select'&&['slides','document'].includes(next.kind)));
    s.thinking=!!explain;
    publish(room);
    if(explain){
      const version=s.version,abort=s.controller=new AbortController();
      s.requestedBy=peer.id;
      const current=()=>rooms.get(room)===s&&version===s.version;
      void speak(room,s,describeStage(next),abort,current,version).finally(()=>{
        if(current()){s.thinking=false;publish(room);nextTurn(room,s);}
      });
    }else nextTurn(room,s);
    return {ok:true};
  }
  async function respond(room,s,question,spoken){
    if(rooms.get(room)!==s)return;
    cancel(room,s,false);
    const version=s.version;
    const current=()=>s.version===version&&rooms.get(room)===s;
    const abort=new AbortController();
    s.controller=abort;
    s.thinking=true;
    s.work={started:Date.now(),steps:[{label:'Thinking'}]};
    const onVerification=({kind,label,failed})=>{
      if(!current()||!s.work||abort.signal.aborted||typeof label!=='string')return;
      const steps=s.work.steps;
      if(steps[0]?.label==='Thinking')steps.shift();
      if(kind==='check')steps.push({label});
      else if(kind==='checked'&&steps.length)Object.assign(steps.at(-1),{label,status:failed?'failed':'done'});
      if(steps.length>16)steps.shift();
      publish(room);
    };
    publish(room);
    try{
      const entries=lines(room,s);
      if(room.notes?.text)entries.push({name:'Shared notes',text:room.notes.text});
      const history=s.histories.get(s.requestedBy)||[];
      const insight=stageInsight(s.stage,question)??visualInsight(s.visual,question);
      if(insight?.index!==undefined&&s.requestedBy===room.host&&s.stage.index!==insight.index){
        s.stage={...s.stage,index:insight.index};
        s.stageRevision++;
        publish(room);
      }
      const computed=insight?.text??meetingCalculation(question,history);
      let answer,report;
      if(computed!==undefined){
        s.work.steps[0].label=insight?'Checked the shared visual':'Answered locally';
        answer=computed;
      }else if(!/^(?:please )?(?:create|draft|make|build|generate)\b/i.test(question)&&!/\b(?:sheet|spreadsheet|document|slides?|email)\b/i.test(question)&&/\b(?:chart|graph|table|csv)\b/i.test(question)&&/\b(?:meeting|decisions?|action items?|tasks?|next steps|discussion)\b/i.test(question)){
        s.work.steps[0].label='Reviewed the discussion';
        const r=recap(entries);
        const chart=/\b(?:chart|graph)\b/i.test(question);
        const decisions=/\bdecisions?\b/i.test(question),actions=/\b(?:actions?|action items?|tasks?|next steps)\b/i.test(question);
        const rows=[...(decisions||!actions?r.decisions:[]).map(t=>['Decision',t]),
          ...(actions||!decisions?r.tasks:[]).map(t=>['Action',t])];
        const topic=decisions===actions?'decisions and actions':decisions?'decisions':'action items';
        if(rows.length){
          answer='Meeting '+topic+(chart?' by speaker':'');
          report={chart,rows,title:answer};
          // One request can render both a tile and an inline report. Keep the
          // live tile snapshot as the single source for subsequent updates.
          if(s.spec?.meeting&&s.spec.prompt===question&&s.visual&&!s.visual.example&&
             (chart?s.visual.panels?.length===1:s.visual.kind==='timeline'))
            report.visualId=s.visual.id;
        }else answer='No '+topic+' captured yet.';
      }else if(action.test(question)){
        review(room,room.get(s.requestedBy),question,entries);
        return;
      }else {
        if(s.visual)entries.push({name:'Shared meeting visual',text:JSON.stringify(s.visual).slice(0,4000)});
        if(s.stage){
          const {title,kind,index,rows,metric}=s.stage;
          entries.push({name:'Shared presentation',text:JSON.stringify({title,metric,rows:kind==='slides'?[[...rows[index],s.stage.slides?.[index]?.right].filter(Boolean)]:kind==='document'?[rows[index]]:kind==='sheet'?[rows[0],rows[index]]:rows})});
        }
        if(askShared){
          try{
            answer=await askShared({question,history,entries,spoken,preferred:s.model,onVerification,feedbackScope:s,signal:AbortSignal.any([abort.signal,AbortSignal.timeout(meetingAnswerTimeoutMs)])});
          }catch{ /* Shared transcript fallback below. */ }
        }else if(apiKey&&entries.length&&question.length<=500){
          try{
            const deadline=AbortSignal.any([abort.signal,AbortSignal.timeout(6000)]);
            answer=await answerMeetingQuestion({apiKey,model:askModel,question:clip(question),history,
              transcript:entries,fetchImpl:(url,init)=>transcribeFetch(url,{...init,signal:AbortSignal.any([init.signal,deadline])})});
          }catch{ /* An extractive answer remains available without the provider. */ }
        }
      }
      if(!current())return;
      if(!report&&computed===undefined&&room.archiveRun)
        rememberScoutArtifact(room,artifacts.written(question,answer));
      answer=answer||fallback(question,entries);
      s.histories.set(s.requestedBy,[...history,{role:'user',content:question},{role:'assistant',content:clip(answer,12000)}].slice(-8));
      message(room,answer,report,completed(s.work),question);
      s.work=null;
      if(spoken&&!s.muted)publish(room);
      if(!spoken||s.muted)return;
      const narration=scoutMath.speech(answer,{live:true});
      const text=narration.length>550?clip(narration,500)+' The rest is in the meeting chat.':narration;
      await speak(room,s,text,abort,current,version);
    }finally{if(current()){s.work=null;s.thinking=false;publish(room);nextTurn(room,s);}}
  }
  function nextTurn(room,s){
    if(s.thinking||rooms.get(room)!==s)return;
    clearTimeout(s.drain);
    // A second, already queued voice question must not cut off the first
    // reply. Fresh speech can still interrupt playback immediately.
    if(s.queue[0]?.spoken&&s.audio?.echoUntil>Date.now()){
      s.drain=setTimeout(()=>nextTurn(room,s),s.audio.echoUntil-Date.now());
      s.drain.unref?.();
      return;
    }
    while(s.queue.length){
      const {who,q,spoken}=s.queue.shift();
      if(!room.has(who)||spoken&&(!s.sharing.has(who)||!room.get(who).state.audio))continue;
      s.requestedBy=who;
      void respond(room,s,q,spoken).catch(()=>{});
      break;
    }
  }
  function showVisual(room,s,spec,projection,id=randomUUID()){
    if(s.spec!==spec)stopData(s);
    if(!spec.automatic&&s.spec!==spec)clearTimeout(s.autoTimer);
    s.interpretation?.abort();
    s.suggestion=null;
    s.spec=spec;
    s.projection=JSON.stringify(projection);
    s.visual={...projection,id,revision:randomUUID(),...(spec.lookup?{lookup:spec.lookup}:{})};
    if(projection.example&&(!spec.raw||projection.question))s.visual.example=projection.question||questions[spec.style]||projection.example;
    if(room.archiveRun){
      const item=artifacts.visual(s.visual);
      if(item||s.visual.style==='board')rememberScoutArtifact(room,item,id);
    }
    publish(room);
  }
  function visualTurn(peer,s,question,ambient){
    const room=peer.room;
    let entries=ambient||visualEntries(lines(room,s));
    const external=s.spec?.kind==='external';
    const format=external&&visualPhrase(question,s.spec).match(/^switch that to a (table|bar|line|pie|donut|doughnut)\b/i);
    if(format){
      const style=format[1].toLowerCase().replace('doughnut','donut');
      const next=sourceFormat(s.spec.snapshot,s.spec.plan,style);
      if(next){
        s.spec.display=style;
        showVisual(room,s,s.spec,{...next,stale:s.visual.stale,automatic:s.spec.automatic},s.visual.id);
      }else if(!s.spec.snapshot&&s.visual.loading)s.spec.display=style;
      else if(!ambient)deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'This format does not fit the current source data.'});
      return true;
    }
    const spec=visualRequest(question,external?null:s.spec,entries);
    if(!spec)return false;
    if(ambient){
      if(['site','image','board'].includes(spec.style)||spec.raw)return false;
      const view=projectVisual(spec,entries,recap(entries));
      if(!view||view.example||view.question)return false;
    }
    if(spec.since!=null)entries=activeEvidence(room,s);
    if(spec.automatic)delete spec.automatic;
    const keepView=spec.revisionTurn;
    if(spec.corrections?.length&&!spec.corrections.at(-1).name)spec.corrections.at(-1).name=peer.name;
    if(spec.kind==='canvas')spec.speaker??=peer.name;
    let view=projectVisual(spec,entries,recap(entries));
    // An ordinary comparison belongs in the reply. Do not swallow it with
    // a missing-series prompt, or use old room figures in place of quotes.
    // Keep explicit stage requests, labeled series and visual follow-ups.
    if(!ambient && spec.kind==='data' && !spec.inline && !spec.supplied && !spec.quarter && !spec.meeting &&
       /\b(?:compare|comparison|versus|vs|side[ -]by[ -]side)\b/i.test(question) &&
       !/\b(?:stage|present|everyone|screen|dashboard|chart|graph|plot|visual|trend|meeting|discussion)\b/i.test(question) &&
       ((!view && !spec.revisionTurn) || /[$€£¥]\s*\d.*[$€£¥]\s*\d/s.test(question)))return false;
    if(!view&&!spec.quarter&&!spec.meeting&&!s.visual&&!roomIntent(question)?.host&&
      (spec.kind==='highlights'||/\b(?:trend|chart|graph|table|timeline|diagram|process|flowchart|plot)\b/i.test(question))){
      spec.title=spec.kind==='flow'?'Process flow':spec.kind==='timeline'?'Meeting timeline':spec.kind==='highlights'?'Recent discussion':'Meeting data';
      spec.awaitData=spec.kind==='flow'?'What happens first, and what comes next?':
        spec.kind==='timeline'?'What milestones or decisions should I include?':
        spec.kind==='highlights'?'What should I capture from the discussion?':
        'Which '+(spec.names.join(' and ')||'')+' figures should I compare?';
      view=projectVisual(spec,entries,recap(entries));
    }
    if(!view){
      if(roomIntent(question)||spec.meeting)return false;
      const error=spec.quarter?'Share two adjacent quarters or six complete monthly figures to compare.':
        spec.kind==='flow'?'Share the steps in order, separated by arrows or “then”.':
        spec.kind==='timeline'?'Share a milestone, decision or action item first.':
        'Share labeled figures in the meeting first, like Sales: Jan 120, Feb 150.';
      deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error});
      return true;
    }
    const now=Date.now();
    s.turns=s.turns.filter(t=>now-t.at<60000);
    if(s.turns.filter(t=>t.who===peer.id).length>=24||s.turns.length>=60){
      deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'Please wait before requesting another visual.'});
      return true;
    }
    s.turns.push({who:peer.id,at:now});
    showVisual(room,s,spec,view,keepView?s.visual?.id:undefined);
    if(!ambient&&askShared&&!spec.raw&&(spec.kind==='highlights'||view.example&&!view.question)){
      const controller=s.interpretation=new AbortController();
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]);
      void interpretBoard(askShared,spec,entries,signal,spec.kind==='highlights'?examples:view.example).then(result=>{
        if(!result||signal.aborted||rooms.get(room)!==s||s.spec!==spec||s.stage||!room.has(peer.id))return;
        const current=visualEntries(lines(room,s));
        if(entries.length!==current.length||entries.some((entry,i)=>entry!==current[i]))return;
        const resolved={...spec,kind:'canvas',style:result.style,interpreted:result.data,awaitData:null,moves:[]};
        const next=projectVisual(resolved,current,recap(current));
        if(next?.rows?.length)showVisual(room,s,resolved,next,s.visual.id);
      }).catch(()=>{}); // Keep the contextual question if extraction is inconclusive.
    }
    return true;
  }
  function propose(peer,s,question,spoken){
    delete peer.scoutReview;
    delete peer.scoutLookup;
    const clarification=spoken && scoutUtilities.voiceClarification(question);
    if(clarification){
      message(peer.room,clarification);
      return true;
    }
    const intent=roomIntent(question);
    // Only private requests preempt the public research and stage paths.
    if(intent?.kind==='chat'&&(scoutCatalog.privateRequest(intent.prompt)||/\bprivately\b/i.test(question)))
      return offer(peer,s,intent,spoken);
    const update=stageCommand(s?.stage,question);
    if(update){
      const result=present(peer,s,{...update,revision:s.stageRevision});
      if(result.error)deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:result.error});
      return true;
    }
    if(s&&!s.stage&&/^(?:please )?(?:pause|stop|disable|resume|enable|start|turn on|turn off) (?:automatic |auto |proactive )visuals[.?!]*$/i.test(question.trim())){
      if(peer.room.host!==peer.id)deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'Only the host can change automatic visuals.'});
      else{
        s.paused=/\b(pause|stop|disable|turn off)\b/i.test(question);
        clearTimeout(s.autoTimer);s.recent=[];
        if(s.paused&&s.visual?.automatic)closeVisual(peer.room,s);
        message(peer.room,s.paused?'Automatic visuals paused. You can still ask for a visual.':'Automatic visuals resumed.');
      }
      return true;
    }
    if(s?.spec?.plan?.kind==='search'&&!s.stage&&
      /^(?:please )?(?:keep (?:it|this|that|the chart) (?:updated|live|up to date)|(?:start|stop|pause) (?:live updates|refreshing|updating|auto refresh)(?: (?:this|that|it))?)[.!?]*$/i.test(question.trim())){
      const stop=/\b(?:stop|pause)\b/i.test(question);
      if(peer.id!==peer.room.host||!stop&&!meetingSearch(s)){
        const error=peer.id!==peer.room.host?'Only the host can change live updates.':'Connect Scout Chat to refresh this search.';
        deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error});
      }else{
        s.spec.rechecks=stop?0:5;
        scheduleSource(peer.room,s,s.spec);
        message(peer.room,s.spec.rechecks?'I’ll check this source once a minute for five minutes. Say “stop live updates” to finish sooner.':'Live updates stopped.');
      }
      return true;
    }
    const projection=presentationIntent(question);
    if(projection?.sourceTag)return offer(peer,s,projection,spoken);
    const design=s&&!s.stage&&designRequest(question,s.visual);
    if(design&&askShared&&s.model!=='local'){
      const room=peer.room,now=Date.now();
      s.turns=s.turns.filter(t=>now-t.at<60000);
      if(s.turns.filter(t=>t.who===peer.id).length>=12||s.turns.length>=60){
        deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'Please wait before requesting another workflow.'});
        return true;
      }
      s.turns.push({who:peer.id,at:now});
      const spec={kind:'proposal',names:[]};
      const old=design.previous?s.visual:null;
      if(!spoken)shareEntry(room,'chat',100,{type:'chat',id:peer.id,name:peer.name,text:'@Scout '+question,at:now,scoutPrompt:true});
      showVisual(room,s,spec,{kind:'canvas',style:'pending',title:'Workflow',columns:[],rows:[],example:'Preparing a proposed workflow…',loading:true},old?.id);
      const controller=s.interpretation=new AbortController();
      const valid=()=>rooms.get(room)===s&&s.spec===spec&&!controller.signal.aborted&&!s.stage;
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]);
      void designProcess(design,askShared,signal,s.model).then(view=>{
        if(!valid())return;
        if(!room.has(peer.id)||spoken&&!s.sharing.has(peer.id)){closeVisual(room,s);return;}
        showVisual(room,s,spec,view,s.visual.id);
      }).catch(()=>{
        if(!valid())return;
        if(old){
          showVisual(room,s,spec,old,old.id);
          deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'I couldn’t validate the changes. The previous workflow is still visible.'});
        }else showVisual(room,s,spec,{kind:'canvas',style:'pending',title:'Workflow',columns:[],rows:[],
          example:'I couldn’t build a reliable plan. Describe the steps and conditions in order.'},s.visual.id);
      });
      return true;
    }
    if(design&&(!askShared||s.model==='local')&&!/(?:then|otherwise|in parallel|→|->)/i.test(question)){
      deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'Connect a shared Scout Chat model to design new workflows, or describe the steps in order.'});
      return true;
    }
    // Keep private file names on the review path. A compound public request
    // builds the cited view first and offers the host slides of that revision.
    const deckPlan=s&&!s.stage&&publicSlideRequest(question,!!meetingSearch(s));
    if(deckPlan){
      const token=peer.scoutLookup=randomUUID();
      return requestSource(peer,s,deckPlan,false,peer.room.host===peer.id?{peer,token,spoken}:undefined);
    }
    if(projection){
      if(projection.useVisual&&s?.visual)projection.visualRevision=s.visual.revision;
      return offer(peer,s,projection,spoken);
    }
    // A fresh web question such as “which has the highest price today?”
    // should not be answered as an inspection of an unrelated visible chart.
    if(s?.visual?.panels&&/\b(?:highest|lowest|maximum|minimum|total|average|mean|values? for)\b/i.test(question)&&
      !/\b(?:online|web|current|today|latest|now)\b/i.test(question)&&visualInsight(s.visual,question))return false;
    const web=s&&!s.stage&&sourceRequest(question,s.spec?.plan,visualEntries(lines(peer.room,s)),true,!!meetingSearch(s));
    if(!web&&(stageInsight(s?.stage,question)||visualInsight(s?.visual,question)))return false;
    if(s?.visual&&!s.stage&&/^(?:please )?(?:stop showing|take down|close|hide|dismiss|remove) (?:that|this|the|our|your)(?: (?:visual|chart|graph|board|whiteboard|diagram|map|dashboard|table))?[.!?]*$/i.test(question.trim())){
      if(peer.room.host!==peer.id)deliver(peer,{type:'scout-control',id:s.id,actor:peer.id,error:'Only the host can close it for everyone. Use Dismiss to hide it in your view.'});
      else closeVisual(peer.room,s);
      return true;
    }
    if(s&&!s.stage&&(web?requestSource(peer,s,web,false):visualTurn(peer,s,question))){
      // Preserve the existing inline report, CSV and artifact path as well.
      if(/\b(?:chart|graph|table|csv)\b/i.test(question)&&/\b(?:meeting|decisions?|action items?|tasks?|next steps|discussion)\b/i.test(question)){
        return false;
      }
      if(!spoken)shareEntry(peer.room,'chat',100,{type:'chat',id:peer.id,name:peer.name,text:'@Scout '+question,at:Date.now(),scoutPrompt:true});
      return true;
    }
    if(!intent)return false;
    return offer(peer,s,intent,spoken);
  }
  function offer(peer,s,intent,spoken){
    const id=s?.id??null,actor=peer.id;
    if(intent.host&&peer.room.host!==actor){
      deliver(peer,{type:'scout-control',id,actor,error:'Only the host can do that in this meeting.'});
      return true;
    }
    const token=randomUUID();
    peer.scoutReview={id,token,spoken,host:intent.host,expires:Date.now()+60000};
    deliver(peer,{type:'scout-control',id,actor,token,intent,spoken});
    return true;
  }
  function ask(room,s,q,spoken,who){
    if(stop.test(q)){cancel(room,s);publish(room);return;}
    const peer=room.get(who);
    if(spoken&&propose(peer,s,q,true))return;
    const now=Date.now();
    s.turns=s.turns.filter(t=>now-t.at<60000);
    if(s.turns.length>=60||s.turns.filter(t=>t.who===who).length>=24||s.queue.length>=8){
      deliver(peer,{type:'scout-control',id:s.id,actor:who,error:'Scout is busy. Please try again shortly.'});return;
    }
    s.turns.push({who,at:now});
    s.queue.push({who,q,spoken});
    nextTurn(room,s);
  }
  function settle(room,s,turn){
    clearTimeout(turn.timer);
    if(!turn.text)return;
    turn.timer=setTimeout(()=>{
      const {who,text}=turn;
      if(rooms.get(room)!==s||s.pending.get(who)!==turn)return;
      s.pending.delete(who);
      if(!s.sharing.has(who)||!room.get(who)?.state.audio||Date.now()-turn.until>4000)return;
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
    if(speaking||(direct&&s.thinking&&s.requestedBy===peer.id)){
      cancel(room,s,false);publish(room);nextTurn(room,s);
    }
    s.quietAfter=now+(interim?1800:800);
    if(interim){for(const turn of s.pending.values())settle(room,s,turn);return;}
    s.lastKey=key;s.lastText=text;
    const pending=s.pending.get(peer.id),continuing=pending?.until>now;
    if(direct||continuing){
      const previous=continuing&&!direct&&pending.key!==key?pending.text:'';
      clearTimeout(pending?.timer);
      const full=[previous,q].filter(Boolean).join(' ');
      if(full.length>4000){s.pending.delete(peer.id);return;}
      s.pending.set(peer.id,{who:peer.id,key,text:full,until:now+(q?2000:8000)});
    }else{
      s.speech=s.speech.filter(e=>e.key!==key).slice(-149);
      const item={key,id:peer.id,name:peer.name,text,at:entry.at};
      s.speech.push(item);retain(room,item);
    }
    for(const turn of s.pending.values())settle(room,s,turn);
  }
  function command(peer,data,personalSearch){
    const room=peer.room,host=room.host===peer.id;
    let s=rooms.get(room);
    const {op}=data;
    if(op==='approve'){
      const review=peer.scoutReview;
      if(!review||review.token!==data.token||review.id!==(s?.id??null)||review.expires<=Date.now()||
        (review.host&&!host)||(review.spoken&&(!s?.sharing.has(peer.id)||!peer.state.audio)))
        return {error:'This request expired or permissions changed. Ask Scout again.'};
      delete peer.scoutReview;
      return {approved:true};
    }
    if((op==='ask'||op==='chat-only')&&typeof data.question==='string'&&data.question.length>4000)
      return {error:'Use up to 4,000 characters or open private Scout chat.'};
    if(op==='draft')return updateDraft(peer,data);
    if(op==='chat-only'&&!s&&typeof data.question==='string'&&data.question.trim()){
      const question=data.question.trim();
      if(propose(peer,s,question,false))return {};
      const entries=[...(room.chat||[]).filter(e=>!e.scout&&!e.scoutPrompt),...(room.transcript||[]).filter(e=>e.type==='caption')].sort((a,b)=>a.at-b.at);
      if(room.notes?.text)entries.push({name:'Shared notes',text:room.notes.text});
      shareEntry(room,'chat',100,{type:'chat',id:peer.id,name:peer.name,text:'@Scout '+question,at:Date.now(),scoutPrompt:true});
      const history=peer.scoutHistory||[];
      const computed=meetingCalculation(question,history);
      const work={started:Date.now(),steps:[{label:computed===undefined?'Thinking':'Answered locally'}]};
      const finish=text=>{
        message(room,text,undefined,completed(work),question);
        peer.scoutHistory=[...history,{role:'user',content:question},{role:'assistant',content:clip(text,12000)}].slice(-8);
      };
      if(computed!==undefined)finish(computed);
      else if(action.test(question))review(room,peer,question,entries);
      else if(askShared){
        peer.askWindow=(peer.askWindow||[]).filter(at=>Date.now()-at<60000);
        if(peer.scoutQuestion||peer.askWindow.length>=24)return {error:'Please wait for Scout before asking again.'};
        peer.askWindow.push(Date.now());
        const controller=peer.scoutQuestion=new AbortController();
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(meetingAnswerTimeoutMs)]);
        deliver(peer,{type:'scout-progress',work});
        void askShared({question,history,entries,signal}).catch(()=>null).then(answer=>{
          if(!controller.signal.aborted&&room.get(peer.id)===peer){
            if(room.archiveRun)rememberScoutArtifact(room,artifacts.written(question,answer));
            finish(answer||fallback(question,entries));
          }
        }).finally(()=>{
          if(peer.scoutQuestion===controller){
            delete peer.scoutQuestion;
            if(room.get(peer.id)===peer)deliver(peer,{type:'scout-progress',work:null});
          }
        });
      }else finish(fallback(question,entries));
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
      const model=typeof data.model==='string'&&data.model.length<=160?data.model:undefined;
      s={id:randomUUID(),model,recent:[],stageRevision:0,stage:null,mode:'On demand',sharing:new Set([...room.keys()].filter(id=>!room.get(id).scoutPaused)),muted:false,thinking:false,speech:[],important:[],histories:new Map(),pending:new Map(),queue:[],turns:[],version:0,quietAfter:0};
      for(const member of room.values()){
        delete member.lastInvite;
        delete member.scoutReview;
        member.scoutQuestion?.abort();
        if(member.scoutHistory)s.histories.set(member.id,member.scoutHistory);
        delete member.scoutHistory;
      }
      rooms.set(room,s);
      publish(room);
      return {value:state(room)};
    }
    if(!s||data.id!==s.id)return {error:'Scout is no longer in this meeting.'};
    if(op==='search-model'){
      if(!host||data.enabled!==false&&typeof personalSearch!=='function')return {error:'A host Chat connection is required.'};
      if(s.spec?.plan?.kind==='search')closeVisual(room,s);
      clearTimeout(s.autoTimer);
      s.personalSearch=data.enabled===true?personalSearch:null;
      return {ok:true};
    }
    if(op==='canvas-edit'){
      const v=s.visual,spec=s.spec;
      if(!v||v.id!==data.visualId||v.kind!=='canvas'||!['board','kanban'].includes(v.style))return {error:'This board is no longer open.'};
      const now=Date.now();
      if(now-(peer.boardAt||0)<65)return {error:'Please slow down.'};
      peer.boardAt=now;
      if(v.style==='board'){
        const a=spec.strokes;
        if(data.undo){
          const i=a.findLastIndex(x=>x.owner===peer.id);
          if(i<0)return {};
          a.splice(i,1);
        }else{
          const p=data.points;
          if(a.length>=48)return {error:'Board full. Undo a stroke or open a fresh board.'};
          if(!Array.isArray(p)||!p.length||p.length>80||!p.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)))return {error:'Invalid stroke.'};
          a.push({owner:peer.id,points:p});
        }
      }else{
        const row=v.rows.find(([status,task])=>task===data.task&&data.from===status);
        if(!row||!statuses.includes(data.to))return {error:'Task changed. Try again.'};
        spec.moves=[...new Map(spec.moves).set(data.task,data.to)].slice(-40);
      }
      const entries=activeEvidence(room,s);
      spec.automatic=false;
      showVisual(room,s,spec,projectVisual(spec,entries,recap(entries)),v.id);
      return {};
    }
    if(op==='close-visual'){
      if(!host||!s.visual||s.visual.id!==data.visualId)return {error:'Only the host can close the current visual for everyone.'};
      closeVisual(room,s);return {};
    }
    if(op==='stage')return present(peer,s,data);
    if(op==='consent'){
      peer.scoutPaused=data.enabled!==true;
      if(data.enabled===true)s.sharing.add(peer.id);
      else revoke(peer,s);
    }else if(op==='stop')cancel(room,s);
    else if(op==='ask'&&typeof data.question==='string'&&data.question.trim()){
      const question=data.question.trim();
      if(propose(peer,s,question,false))return {};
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
      if(s)clearPending(s,peer.id);
      if(peer.scoutReview?.spoken)delete peer.scoutReview;
    },
    consent:peer=>rooms.get(peer.room)?.sharing.has(peer.id),
    audio:(room,id)=>{const a=rooms.get(room)?.audio;return a?.until>Date.now()&&a.token===id?a.bytes:null;},
    summary:room=>rooms.has(room)?recap(lines(room,rooms.get(room))):null};
}

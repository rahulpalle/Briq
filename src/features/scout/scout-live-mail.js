// Visual navigation is deliberately separate from model output. Only direct user
// turns can request edits. Search hits/receipts from Scout can move the view only.
// Strip speech fillers from read-only row requests. Never rewrite dictated
// content, approvals, quoted subjects or a second instruction in a chain.
function scoutMailReadCommand(input){
  const command=input.trim().replace(/^(?:(?:hey|hi|scout|please|now|ok(?:ay)?|just)[ ,.!]+|(?:can|could|would|will) (?:you|u) |go ahead and )+/i,'');
  if(!/^(?:open|click|read|show|pull up|look at)\s/i.test(command) ||
    /["“”;\n]|\b(?:and|then|send|delete|archive|reply|draft|write|approve|confirm|forward|titled|subject|saying)\b/i.test(command))return input;
  return command.replace(/[.?!]+$/,'')
    .replace(/(?:,? (?:please|for me|right (?:here|there)|in here|here|in this (?:pane|view|call)|(?:on|from) (?:the |my |this )?screen(?: above)?|out loud|to me))+$/i,'')
    .replace(/^(?:open up|click(?: on| into)?) /i,'open ')
    .replace(/^(open|read) (it|this|that|(?:this|that|the) (?:one|email|message|thread)) up$/i,'$1 $2')
    .replace(/^(open|read) (?:this|that) (first|second|third|fourth|last|top)\b/i,'$1 the $2')
    .replace(/^(open|read) (?:the )?(?:top (email|message|one|row)|(one|email|message|row) (?:at the top|on top))$/i,
      (_,verb,before,after)=>verb+' first '+((before || after).toLowerCase()==='email'?'email':'one'))
    .replace(/^(open|read) (?:the )?(?:(?:highlighted|selected|current) (?:email|message|one|row)|(?:email|message|one) (?:above|you just (?:read|mentioned|showed me)))$/i,'$1 that one');
}

// Resolve a spoken title or sender against Mail's own thread list. Never
// interpret an address, subject or provider response as another command.
function scoutMailOpenRequest(input,focused){
  const command=scoutMailReadCommand(input).trim().replace(/^(?:(?:hey|hi|scout|please|now|okay)[ ,.!]+|(?:can|could|would|will) (?:you|u) )+/i,'')
    .replace(/\be-mail\b/gi,'email').replace(/[.!?]+$/,'').replace(/(?:,? please| for me| (?:out loud|to me))$/i,'');
  const match=/^(open(?: up)?|click(?: on| into)?|read(?: me| out)?|pull up|look at|show(?: me)?) (.+)$/i.exec(command);
  if(!match)return;
  const op=/^read/i.test(match[1])?'read':'open';
  const value=match[2].replace(/^(?:my|the|this|that) /i,'');
  if(/\b(?:and|then) (?:also |then )?(?:send|reply|open|add|check|forward|read|summari[sz]e|archive|delete|draft|show|mark|tell|write|click|compare|review)\b|[;\n]/i.test(value))return;
  const latest=/^(?:latest|newest|most recent) /i.test(value);
  const first=/^first /i.test(value);
  const name=value.replace(/^(?:latest|newest|most recent|first) /i,'');
  const unquote=s=>s.trim().replace(/^["“'‘](.+)["”'’]$/,'$1').trim();
  const item=spec=>({kind:'item',op,match:spec,latest,first});
  let m;
  if((m=/^(.+?)['’]s (email|mail|message|thread)$/i.exec(name)) &&
     (focused || /^(email|mail)$/i.test(m[2])))return item({sender:unquote(m[1])});
  if((m=/^(?:email|mail) (.+?) (?:sent|wrote)(?: me)?$/i.exec(name)))return item({sender:unquote(m[1])});
  if((m=/^(?:email|mail|message|one|thread) from (.+?)(?: (?:about|titled|with (?:the )?subject) (.+))?$/i.exec(name)) &&
    (focused || /^(?:email|mail) /i.test(name)))
    return item({sender:unquote(m[1]),subject:m[2]&&unquote(m[2])});
  if((m=/^(?:email|mail|message|one|thread) (?:about|titled|called|named|saying|that says|with (?:the )?subject(?: line)?|with (?:the )?title)[: ]+(.+)$/i.exec(name)) &&
    (focused || /^(?:email|mail) /i.test(name)))return item({subject:unquote(m[1])});
  if((m=/^(?:email|mail|message|thread)[: ]+([“"].+[”"])$/i.exec(name)))return item({subject:unquote(m[1])});
  if(/^["“].+["”]$/.test(name) && (focused || /\b(?:receipt|invoice|order confirmation) from\b/i.test(name)))
    return item({subject:unquote(name)});
  if((m=/^(?:your |my )?(receipt|invoice|order confirmation)(?: email)? from (.+)$/i.exec(name)))
    return item({subject:m[1],sender:unquote(m[2])});
  if((m=/^(.+?) (receipt|invoice|order confirmation)(?: email)?$/i.exec(name)) &&
    !/\b(?:and|to|for|in|from|with|about|plus|new|an?|email|mail)\b/i.test(m[1]))
    return item({sender:unquote(m[1]),subject:m[2]});
  if((m=/^(.+?) (?:email|mail)$/i.exec(name)) &&
    !/^(?:a|an|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|new|blank|sent|unread|read|pinned|starred|next|previous|this|that|current|selected|open|my|the|all|\d+(?:st|nd|rd|th)?)$/i.test(m[1]) &&
    !/\b(?:and|plus|alongside|with|in|to|from|about|draft)\b/i.test(m[1]))
    return item({label:unquote(m[1])});
}

function scoutMailMatches(messages,match){
  const key=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const includes=(value,needle)=>!!key(needle) && (' '+key(value)+' ').includes(' '+key(needle)+' ');
  const from=item=>match.sender?.includes('@')?
    (item.from?.match(/<([^>]+)>/)?.[1] || item.from || '').trim().toLowerCase()===match.sender.toLowerCase():
    includes(item.from,match.sender);
  const found=messages.filter(item=>
    (!match.sender || from(item)) && (!match.subject || includes(item.subject,match.subject)) &&
    (!match.label || includes(item.from,match.label) || includes(item.subject,match.label)));
  // An exact title is stronger than a prefix or a reply with a similar subject.
  const exact=found.filter(item=>key(item.subject) && key(item.subject)===key(match.subject || match.label));
  return exact.length?exact:found;
}

function scoutMailIntent(input,open){
  const text=input.trim().replace(/^(?:(?:hey[ ,]+)?scout[ ,]+|please |(?:can|would|could) (?:you|u) )+/i,'')
    .replace(/\be-mail/gi,'email').replace(/[, ]+please[.?!]?$/i,'').trim();
  const cmd=scoutMailReadCommand(text).replace(/[.!?]+$/,'')
    .replace(/^(?:click(?: on| into)?|open up) /i,'open ')
    .replace(/^(open|read|show|highlight|select)(?: me)? (?:the |my )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|next|previous|\d+)(?: one| result| row| item| email| message| thread)? (?:in|from|on) (?:the |my )?(?:mail|inbox|email)(?: pane| view)?$/i,
      (_,verb,order)=>(verb.toLowerCase()==='select'?'highlight':verb)+' '+order+' email')
    .replace(/^(?:go|take me) (?:back )?to (?:the )?(next|previous)\b/i,'open $1')
    .replace(/^take me back to /i,'show ')
    .replace(/^read (.+) (?:to me|out loud)$/i,'read $1')
    .replace(/^what (?:does|did) (.+) say$/i,'read $1')
    .replace(/^(?:read|open|show|highlight) (?:the )?(?:(?:email|message) )?number (one|two|three|four|five|six|seven|eight|nine|ten)$/i,(match,n)=>
      match.slice(0,-n.length)+(1+['one','two','three','four','five','six','seven','eight','nine','ten'].indexOf(n.toLowerCase())));
  const mail=/\b(?:inbox(?:es)?|emails?|mail|mailbox|gmail|outlook)\b/i.test(cmd);
  if(open && /^(?:close|hide|dismiss|exit)(?: the| my)?(?: mail| email| inbox| workspace| everything| this)?$|^(?:go )?back to (?:the )?(?:call|scout)$/i.test(cmd))return {kind:'close'};
  if(open && /^(?:go )?back(?: to (?:the |my )?(?:list|messages|emails))?$/i.test(cmd))return {kind:'back'};
  if(open && /^(?:scroll|page) (up|down|to (?:the )?(?:top|bottom))$/i.test(cmd))return {kind:'scroll',direction:cmd.toLowerCase()};
  if(open && /^(?:show|view|open|list)(?: me)?(?: the| all| this)? attachments?$/i.test(cmd))return {kind:'attachments'};
  if(open && /^(?:continue|keep going|read more|show more|more|next (?:batch|page)|resume)$/i.test(cmd))return {kind:'more'};
  if(open && /^(?:stop|pause|stop (?:reading|talking|speaking)|let me take over|i['’]ll take over)$/i.test(cmd))return {kind:'pause'};
  if(open && /^(?:send(?: it| this| the email| the message)?|save (?:it |this )?(?:as )?(?:a |the )?draft)$/i.test(cmd))return {kind:'submit',send:/^send/i.test(cmd)};
  let m;
  if(open && /^(?:open|read) (?:the |this |that |selected |current )(?:email|message|one|thread)$/i.test(cmd))
    return {kind:'item',op:/^read/i.test(cmd)?'read':'open',target:'this'};
  if((m=/^(?:switch to|open|show(?: me)?|view) (?:my |the )?(gmail|outlook|inbox|email|mail|emails|mailbox)$/i.exec(cmd)))
    return {kind:'folder',folder:'inbox',provider:cmd.match(/\b(gmail|outlook)\b/i)?.[0].toLowerCase()};
  if((m=/^(read|open|show)(?: me)? (?:my |the )?(?:latest|newest|most recent) email$/i.exec(cmd)))
    return {kind:'item',op:/^read/i.test(cmd)?'read':'open',index:0,folder:'inbox'};
  if(open && (m=/^(?:(?:set|change|update|replace|make) (?:the )?)?(subject|recipient|to|cc|bcc|message|body)(?: (?:to|with|say|line to))?[: ]+(.+)$/is.exec(text)))
    return {kind:'edit',field:m[1].toLowerCase(),value:/^(?:recipient|to|cc|bcc)$/i.test(m[1])?m[2].replace(/[.!?]+$/,''):m[2]};
  if(open && (m=/^(add|append|type|write|say|dictate)[: ]+(.+)$/is.exec(text)) && !/^(?:an? |the )?(?:new )?(?:email|draft|reply|message)\b/i.test(m[2]))return {kind:'edit',field:'body',append:true,value:m[2]};
  if((open || mail) && (m=/^(?:open |show |start |compose |create |draft |write |make |prepare |new |me |an? |blank )+(?:email|mail|email draft|composer)(?: to ([^\s,;<>]+@[^\s,;<>.]+(?:\.[^\s,;<>.]+)+))?(?: (?:titled|with (?:the )?subject|about) (.+?))?(?:(?:[, ]+(?:saying|that says|saying that) |: )(.+))?$/is.exec(cmd))){
    // Leave generative writing to the conversational agent.
    if(!m[2] || m[3])return {kind:'compose',to:m[1],subject:m[2],body:m[3] && m[3]+text.slice(cmd.length)};
  }
  if((open || mail) && (m=/^(?:search(?: for)?|find|look for|show(?: me)?)(?: (?:in |my |the )*(inbox|mail|emails?|messages?))? (?:for |from |about |containing |with )(.+)$/i.exec(cmd)))
    return {kind:'search',term:m[2],...(/^inbox$/i.test(m[1])?{folder:'inbox'}:{})};
  if(open && (m=/^(?:search(?: for)?|find) (.+)$/i.exec(cmd)))return {kind:'search',term:m[1]};
  if(open && /^(?:clear (?:the )?(?:search|filters?)|refresh(?: the)?(?: inbox| mail)?|show all(?: messages| emails)?)$/i.test(cmd))return {kind:'search',term:''};
  if(open && (m=/^sort(?: by)? (subject|newest|date|subject descending)$/i.exec(cmd)))return {kind:'sort',sort:/descending/i.test(cmd)?2:/subject/i.test(cmd)?1:0};
  const folders={inbox:'inbox',inboxes:'inbox',pinned:'pinned',starred:'starred',sent:'sent',drafts:'drafts',scheduled:'scheduled',
    spam:'spam',trash:'trash',archived:'archive',archive:'archive',all:'all',tags:'tags',shared:'shared',important:'important'};
  if((open || mail) && (m=/^(?:show me |show |check |open |go to |switch to |pull up |view |my |the )*(?:all )?(?:(gmail|outlook) )?(inbox|inboxes|pinned|starred|sent|drafts|scheduled|spam|trash|archived|archive|all|tags|shared|important)(?: (?:mail|folder|emails?|messages?))?$/i.exec(cmd)))
    return {kind:'folder',folder:folders[m[2].toLowerCase()],provider:m[1]?.toLowerCase()};
  if((open || mail) && (m=/^(?:(?:go (?:over|through)|walk me through|review|read(?: me)?|check|open|show(?: me)?|list|pull up|take me to|look at|view) )?(?:(?:my|the|all|last|new|latest|recent|most recent|unread|read|gmail|outlook|\d+|three|five|ten) )*(?:emails?|mail|inbox|mailbox|gmail|outlook|messages?)$/i.exec(cmd))){
    const count=cmd.match(/\b(\d+|three|five|ten)\b/i)?.[1].toLowerCase();
    const review=/^(go |walk |review|read |check )/i.test(cmd);
    return {kind:review?'review':'folder',folder:'inbox',provider:cmd.match(/\b(gmail|outlook)\b/i)?.[0].toLowerCase(),
      filter:/\b(unread|new)\b/i.test(cmd)?1:/\b(?:show|list|open).*\bread\b/i.test(cmd)?2:0,
      count:({three:3,five:5,ten:10})[count] || Number(count) || (/\ball\b/i.test(cmd)?Infinity:5)};
  }
  if(!open && !mail)return;
  const order=['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'];
  if((m=/^(reply(?: to)?|respond(?: to)?|forward|open|read(?: out)?|show|highlight|star|unstar|pin|unpin|delete|archive|unarchive|mark|next|previous)(?: (?:my |the )?(?:email |message |one )?(?:number )?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|next|previous|latest|this|that|it|current|\d+(?:st|nd|rd|th)?))?(?: (?:email|message|one|thread))?(?: (?:as )?(read|unread))?(?: (?:to )?([^\s@]+@[^\s@]+))?(?:[, ]+(?:and (?:tell (?:them|him|her)|say|write)|saying|with|that) (.+))?$/is.exec(cmd))){
    let op=m[1].toLowerCase(),target=m[2]?.toLowerCase();
    if(['next','previous'].includes(op)){target=op;op='open';}
    if(!target && ['show','open','highlight'].includes(op))return;
    if(op==='mark' && !m[3])return;
    if(op!=='mark' && m[3] || (m[4] || m[5]) && !/^(reply|respond|forward)/.test(op))return;
    if(op==='mark')op+=' '+m[3].toLowerCase();
    if(/^(reply|respond)/.test(op))op='reply';
    const index=order.includes(target)?order.indexOf(target):/^\d/.test(target)?parseInt(target,10)-1:target==='latest'?0:null;
    return {kind:'item',op,target,index,to:m[4],body:m[5] && m[5]+text.slice(cmd.length)};
  }
}

// Multi-step navigation uses only the read paths of the native mailbox.
// A write, draft or approval must be handled as a complete user request.
function scoutCallMailRead(part,focus){
  if(!/\b(?:mail|inbox|gmail|outlook|emails?)\b/i.test(part) && focus!=='Mail')return;
  const input=part.replace(/^(?:find|show) (?:me )?(?:the )?(latest|most recent|newest) email from /i,'open the latest email from ')
    .replace(/ (?:result|row|item)([.!?]*)$/i,' email$1');
  const intent=scoutMailOpenRequest(input,focus==='Mail') || scoutMailIntent(input,focus==='Mail');
  if(intent?.kind==='item' && /^(?:open|read|show|highlight)$/.test(intent.op))return intent;
  if(intent?.kind==='search' && intent.term.length<=240 && !/\b(?:and|then)\b/i.test(intent.term))return intent;
  if(intent?.kind==='folder' && intent.folder!=='tags')return intent;
}

window.createScoutLiveMail=function({dialog,showReview,showFileMode,chat,signal,reduced,hidePanel,stopSpeaking,say,status}){
  const stage=dialog.querySelector('.voice-stage');
  const make=(tag,cls,label)=>{
    const el=document.createElement(tag);
    el.className=cls;
    if(label)el.textContent=label;
    return el;
  };
  const surface=make('section','scout-live');
  surface.ariaLabel='Mail';
  const closeButton=make('button','live-close','×');
  closeButton.ariaLabel=closeButton.title='Close Mail';
  const pointer=make('div','scout-pointer live-pointer');
  pointer.setAttribute('aria-hidden','true');
  pointer.dataset.name='Scout';
  pointer.hidden=true;
  const confirm=make('div','live-confirm');
  confirm.hidden=true;
  const cancel=make('button','','Cancel'),approve=make('button',''),summary=make('span','');
  confirm.append(summary,cancel,approve);
  const inCall=()=>dialog.open && !signal.aborted;
  const shown=()=>inCall() && views.visible('Mail');
  const doc=()=>frame?.contentDocument;
  const box=()=>doc()?.querySelector('.comm-connected-mail')?.scoutMailbox;
  const draft=()=>Array.from(doc()?.querySelectorAll('dialog[open] .compose-sheet form,.mail-inline-compose:not([hidden]) form') || [])
    .find(form=>form.getClientRects().length)?.scoutDraft;
  const canRead=()=>inCall() && !!chat.mailAccess();
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const invalid=()=>new DOMException('Stopped','AbortError');
  const fail=message=>{throw Object.assign(Error(message),{userNotice:message});};
  let frame,job,pointed,position,mentioned,pending,busy=false,turn=0,manual=0;
  function clearPointer(){
    pointed?.classList.remove('scout-pointed');
    pointed=null;
    pointer.hidden=true;
  }
  let narrationId=0;
  function stop(){
    narrationId++;
    guide.pause();
    workflow.cancel();
    job?.abort();
    job=null;
    clearPointer();
  }
  function invalidate(){
    pending=null;
    confirm.hidden=true;
    summary.textContent='';
  }
  const views=scoutLiveViews.create({dialog,surface,stage,pointer,closeButton,signal,showFileMode,
    change:action=>{
      if(!inCall() || chat.status().away || busy || chat.status().decision)return;
      if(dialog.dataset.view==='Minimize')showReview();
      if(!canRead()){status('To open workspace views, choose Entire workspace and current page in Scout.');return;}
      stopSpeaking();
      ++manual;
      changeViews(action);
    },
    interact:(name,event)=>{
      if(!inCall() || (name!=='resize' && !views.visible(name)))return;
      ++manual;
      workflow.interact(name,event);
      if(job || guide.active)stopSpeaking();
      guide.cancel();
      invalidate();
      clearPointer();
      if(name==='Mail')position=mentioned=null;
    },
    discarded:name=>{if(name==='Mail'){frame=null;position=mentioned=null;}}
  });
  const workflow=scoutLiveWorkflows.create({views,point,status,signal,mailRead:scoutCallMailRead,openMail:chainMail,
    presented:()=>dialog.dispatchEvent(new Event('scout-output-shown')),canRead:()=>canRead() && !chat.status().away});
  const guide=scoutLiveWorkflows.walkthrough({views,point,clearPointer,say,status,reduced,
    valid:()=>canRead() && !chat.status().away && !chat.status().decision && !pending && !busy && dialog.dataset.view!=='Minimize'});
  function close(discard=false){
    guide.cancel();
    ++turn;
    workflow.reset(discard);
    if(job && !signal.aborted){stopSpeaking();status('');}
    stop();
    invalidate();
    views.clear(discard);
  }
  function changeViews(action){
    guide.cancel();
    ++turn;
    stop();
    invalidate();
    if(!action.notice)hidePanel();
    const previous=views.active;
    const note=views.apply(action);
    if(!note){
      if(!action.views.length)workflow.reset();
      else {
        const added=action.views.filter(key=>!previous.includes(key));
        workflow.changed(added.at(-1) || action.views[0]);
        for(const key of added)void workflow.restore(key);
      }
    }
    frame=views.mail;
    if(!views.visible('Mail'))mentioned=null;
    status(note);
    return note;
  }
  closeButton.onclick=()=>{stopSpeaking();close();status('');};
  signal.addEventListener('abort',()=>{close(true);confirm.remove();},{once:true});
  function show(initial={}){
    if(!canRead())return false;
    const note=views.ensureMail(initial);
    if(note){status(note);return false;}
    frame=views.mail;
    return true;
  }
  // A user interruption, tab change or permission change cancels every
  // outstanding scroll, load, typing animation and queued narration.
  function mailContext(check,signal){
    const wait=async test=>{
      const until=Date.now()+30000;
      for(;;){
        check();
        const value=test();
        if(value)return value;
        if(Date.now()>until)fail('Mail is taking too long to respond. Try refreshing the inbox.');
        await delay(35);
      }
    };
    async function tell(line){
      check();
      await say(line);
      check();
    }
    return {check,wait,tell,signal};
  }
  async function chainMail(intent,validate,signal){
    const check=()=>{
      validate();
      if(!shown() || frame!==views.mail || !canRead())throw invalid();
    };
    const ctx=mailContext(check,signal);
    check();
    if(draft() || doc()?.querySelector('dialog[open]'))fail('Finish or close the open dialog before navigating.');
    const b=await mailbox(ctx,intent);
    check();
    if(intent.kind==='item'){
      // An ambiguous lookup or a missing message must stop the chain.
      let line;
      await itemAction(intent,b,{...ctx,tell:async text=>{check();line=text;}});
      check();
      if(intent.match && intent.index==null || !line || (['open','read'].includes(intent.op) && !b.current))
        fail(line || 'Choose the email in Mail first.');
      return line;
    }
    if(b.failed || intent.kind==='search' && !b.messages.length)
      fail(b.failed?'Some mail couldn’t be loaded.':'No matching messages.');
    return intent.kind==='search'?'Results for '+intent.term+'.':'Showing Mail.';
  }
  function run(task,quiet=false,initial){
    stop();
    const controller=job=new AbortController();
    const check=()=>{
      if(controller.signal.aborted || !shown() || !chat.mailAccess())throw invalid();
    };
    return Promise.resolve().then(()=>{
      if(controller.signal.aborted)throw invalid();
      if(!show(initial))throw invalid();
      check();
      return task(mailContext(check,controller.signal));
    }).catch(error=>{
      if(!quiet && !controller.signal.aborted && error.name!=='AbortError' && shown()){
        status(error.userNotice || 'I couldn’t finish that Mail request. Check the current view and try again.');
      }
    }).finally(()=>{if(job===controller)job=null;});
  }
  async function point(el,check,click=false,owner=frame,scroll=true){
    check();
    if(!el?.isConnected)return;
    pointed?.classList.remove('scout-pointed');
    pointed=el;
    el.classList.add('scout-pointed');
    if(scroll)el.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced.matches?'instant':'smooth'});
    const locate=()=>{
      const r=el.getBoundingClientRect();
      const x=Math.max(4,Math.min(owner.clientWidth-72,r.x+Math.min(r.width*.53,375)));
      const y=Math.max(4,Math.min(owner.clientHeight-43,r.y+Math.min(22,r.height*.58)+(el.hasAttribute('data-focus')?20:0)));
      pointer.style.transform='translate('+(owner.offsetLeft+x)+'px,'+(owner.offsetTop+y)+'px)';
    };
    locate();
    pointer.hidden=false;
    if(!reduced.matches){
      await delay(245);check();locate();
      await delay(155);check();
    }
    if(!el.isConnected)throw invalid();
    if(click && !reduced.matches){
      pointer.animate([{scale:'1'},{scale:'.77'},{scale:'1'}],{duration:175});
      await delay(100);check();
    }
  }
  function available(b){
    if(!b.sources.length)fail(b.failed?'Mail is offline. Check Accounts in Mail.':'Connect or select an inbox in Mail first.');
  }
  async function mailbox({wait,check},intent={}){
    const win=await wait(()=>doc()?.querySelector('.comm-connected-mail') && frame.contentWindow);
    // Do not wait for the default inbox to load before switching accounts.
    if(!box() && !intent.folder && doc().querySelector('.comm-connected-mail[data-mail-ready]')){
      win.openMailFolder('inbox');
    }
    const {folder,provider,connectionId}=intent;
    if(folder){
      position=mentioned=null;
      const selection=win.getMailSelection();
      if((!box() && doc().querySelector('.comm-connected-mail[data-mail-ready]')) || selection.folder!==folder || selection.provider!==(provider || null) ||
        selection.connection!==(connectionId || null) || intent.refresh){
        win.openMailFolder(folder,provider || null,null,connectionId || null);
      }
      if(folder==='tags'){status('Tags');return;}
    }
    const b=await wait(()=>{
      const api=box();
      return api && (!folder || api.folder===folder) && !api.busy && api;
    });
    available(b);
    if(folder || intent.kind==='search' || intent.kind==='sort'){
      mentioned=null;
      if(b.selected)b.back();
      if(intent.kind==='sort'){
        position=null;
        b.sortBy(intent.sort);
      }else if(intent.term!==undefined || intent.filter || b.filtered){
        position=null;
        await b.search(intent.term || '',intent.filter);
        check();
      }
    }
    return b;
  }
  async function ensureIndex(b,index,{check,wait}){
    if(index<0)return;
    while(index>=b.messages.length && b.more){
      await wait(()=>!b.busy);
      if(!b.more)break;
      await b.loadMore();
      check();
      if(b!==box())throw invalid();
    }
    return b.messages[index];
  }
  const clean=s=>(s || '').replace(/\s+/g,' ').trim();
  const who=(item,b)=>clean(['sent','drafts'].includes(b.folder)?item.to:item.from).replace(/\s*<[^>]+>$/,'').replace(/^"|"$/g,'') || 'Unknown sender';
  const subject=item=>clean(item.subject) || 'No subject';
  // A spoken answer can identify a row, but cannot itself request an action.
  // Remember only an unambiguous reference in this exact mounted mailbox.
  function rememberMail(line){
    mentioned=null;
    const b=shown() && box();
    if(!b || !canRead() || b.selected || draft())return;
    const key=value=>clean(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    const words=' '+key(line)+' ';
    const contains=value=>value.length>=4 && words.includes(' '+value+' ');
    const matches=b.messages.filter(item=>contains(key(item.subject)) || (item.from && contains(key(who(item,b)))));
    if(matches.length===1)mentioned=matches[0];
  }
  function currentIndex(b){
    return b.messages.indexOf(b.selected || position);
  }
  async function focusItem(b,item,ctx,click=false){
    if(b.selected)b.back();
    position=item;
    const row=b.row(item);
    if(!row)fail('That email is no longer in this list.');
    await point(row,ctx.check,click);
    if(box()!==b || !b.messages.includes(item))throw invalid();
  }
  async function review(b,start,count,ctx){
    if(b.selected)b.back();
    for(let n=0;n<count;n++){
      const item=await ensureIndex(b,start+n,ctx);
      if(!item){
        if(!n)await ctx.tell(b.failed?'I couldn’t load the rest of your mail.':start?'That’s the end of this list.':'There are no matching emails.');
        return;
      }
      await focusItem(b,item,ctx);
      const snippet=clean(frame.contentWindow.plainMail(item) || item.preview).slice(0,210);
      await ctx.tell(who(item,b)+'. '+subject(item)+'.'+(snippet?' '+snippet:''));
    }
  }
  async function fill(form,field,value,append,ctx){
    const target=form[field];
    if(!target || target.readOnly)fail('This field is not editable.');
    if(field==='cc' || field==='bcc')target.closest('.compose-copy-row').hidden=false;
    await point(target,ctx.check);
    const rich=target===form.rich;
    const old=rich?target.innerText:target.value;
    const next=append && old?old+' '+value:value;
    const write=part=>{
      if(rich)target.innerText=part;
      else target.value=part;
    };
    // Set the real value atomically so an interruption cannot strand half
    // an address in the editor. Reveal text without altering the saved draft.
    ctx.check();
    if(draft()!==form || !chat.mailAccess()?.actions)throw invalid();
    if(rich && append && old)target.append(doc().createTextNode(' '+value));
    else write(next);
    if(!reduced.matches && !old)target.animate(
      [{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0)'}],
      {duration:Math.min(1200,200+value.length*7),easing:'steps(36,end)'});
    target.dispatchEvent(new frame.contentWindow.Event('input',{bubbles:true}));
  }
  async function compose(intent,b,ctx){
    if(draft())fail('Finish or close the current draft first.');
    const win=frame.contentWindow;
    if(intent.kind==='compose'){
      const sender=b.sources.length===1?b.sources[0]:null;
      if(!sender){
        // Use Mail's native account picker. Its callback must retain all
        // requested fields even though choosing a sender stops navigation.
        const {to,subject,body}=intent;
        await win.composeMail({to,subject,body});
        return ctx.tell('Choose a sending account in Mail to continue your draft.');
      }
      await win.composeCloudMail(sender.provider,{},win.render,null,sender.connectionId);
    }else{
      const control=b.reader.querySelector('.comm-reader-actions [aria-label="'+(intent.op==='reply'?'Reply':'Forward')+'"]');
      if(!control)fail('This email cannot be replied to or forwarded here.');
      await point(control,ctx.check,true);
      control.click();
    }
    const form=await ctx.wait(draft);
    if(intent.to)await fill(form,'to',intent.to,false,ctx);
    if(intent.subject)await fill(form,'subject',intent.subject,false,ctx);
    if(intent.body){
      const body=intent.op==='forward'?intent.body+form.rich.innerText:intent.body;
      await fill(form,'rich',body,false,ctx);
    }
    clearPointer();
    if(intent.generated)return;
    await ctx.tell(intent.body?'Here’s the draft. You can edit it before sending.':'What would you like to write?');
  }
  function ask(label,detail,valid,commit){
    if(!chat.mailAccess()?.actions)fail('Enable workspace actions before asking Scout to make changes.');
    invalidate();
    if(dialog.dataset.view==='Miniplayer')showReview();
    pending={label,valid,commit};
    summary.textContent=detail;
    approve.textContent=label;
    if(!confirm.isConnected)dialog.querySelector('footer').prepend(confirm);
    confirm.hidden=false;
    if(dialog.dataset.view==='Minimize')return say('Restore the call to review this action.');
    return say('Review the action on screen. Say “confirm '+label.toLowerCase()+'” or “cancel”.');
  }
  async function decide(item,ok){
    if(!item || item!==pending || busy)return;
    const valid=shown() && dialog.dataset.view!=='Minimize' && !document.hidden && chat.mailAccess()?.actions && !chat.status().work && item.valid();
    stopSpeaking();
    invalidate();
    if(!ok)return status('Cancelled.');
    if(!valid)return status('This action changed. Review it again.');
    busy=true;
    const current=turn;
    status('Working…');
    try{
      const line=await item.commit();
      if(shown() && current===turn)status(line);
    }catch{
      if(shown() && current===turn)status('Mail did not confirm the change. Check the mailbox before retrying.');
    }finally{busy=false;}
  }
  cancel.onclick=()=>decide(pending,false);
  approve.onclick=()=>decide(pending,true);
  function submitDraft(send,form,start){
    if(!form || start?.draft!==form || !start.version || form.snapshot()!==start.version)
      fail('Review the current draft before asking me to send or save it.');
    if(send && (!form.to.value.trim() || !form.to.checkValidity()))fail('Add a valid recipient before sending.');
    const addresses=[form.to,form.cc,form.bcc].filter(el=>el.value.trim())
      .map(el=>el.getAttribute('aria-label')+' '+el.value.trim());
    const label=send?'Send':'Save draft';
    return ask(label,form.sender+' → '+(addresses.join(', ') || 'No recipient')+' · '+(form.subject.value || 'No subject')+form.fileSummary,
      ()=>draft()===form && form.snapshot()===start.version,async()=>{
        const ok=await form.commit(start.version,send);
        if(!ok)throw Error('Not confirmed');
        return send?'Message sent.':'Draft saved.';
      });
  }
  async function itemAction(intent,b,ctx){
    const {op,target}=intent;
    if(intent.match){
      const {sender,subject,label}=intent.match;
      let hits=scoutMailMatches(b.messages,intent.match);
      // Use the same message object, provider and connection as a manual
      // click. Only request a search if the current page has no matching row.
      if(!hits.length && !intent.local && !b.failed){
        await b.search(subject || sender || label);
        ctx.check();
        if(b!==box())throw invalid();
        hits=scoutMailMatches(b.messages,intent.match);
      }
      if(!hits.length)return ctx.tell(b.failed?'Mail couldn’t finish the lookup. Try again shortly.':'I couldn’t find a matching email in this folder.');
      const selected=hits.includes(b.selected)?b.selected:null;
      if(hits.length>1 && !intent.latest && !intent.first && !selected){
        const numbers=hits.slice(0,4).map(item=>b.messages.indexOf(item)+1);
        return ctx.tell('I found several matching emails. Which one? Say “open number '+numbers[0]+'” or choose another row ('+numbers.join(', ')+').');
      }
      // Subject sorting changes row order. “First” follows the visible
      // list, while “latest” still means the newest message.
      const time=item=>new Date(item.date).getTime() || 0;
      const choice=intent.latest?hits.reduce((a,b)=>time(a)>=time(b)?a:b):intent.first?hits[0]:selected || hits[0];
      intent.index=b.messages.indexOf(choice);
    }
    let current=currentIndex(b);
    if(current<0 && intent.index==null && ['open','read'].includes(op) && ['it','this','that','current'].includes(target)){
      if(b.messages.includes(mentioned))current=b.messages.indexOf(mentioned);
      else if(b.messages.length===1 && !b.more)current=0;
    }
    const index=intent.index ?? (target==='last'?b.messages.length-1:target==='next'?current+1:target==='previous'?current-1:current);
    const item=await ensureIndex(b,index,ctx);
    if(!item)fail('Which email? Say a number or select a message.');
    if(['star','unstar','pin','unpin','mark read','mark unread','delete','archive','unarchive'].includes(op)){
      if(item.recovery || item.record || b.folder==='drafts')fail('Use the draft controls for this email.');
      if(b.selected!==item)await focusItem(b,item,ctx);
      const label=op[0].toUpperCase()+op.slice(1);
      return ask(label,who(item,b)+' · '+subject(item),
        ()=>box()===b && (b.selected || position)===item && b.messages.includes(item),
        async()=>{await b.apply(item,op);return 'Updated “'+subject(item)+'”.';});
    }
    if(op==='show' || op==='highlight'){
      await focusItem(b,item,ctx);
      return ctx.tell(who(item,b)+'. '+subject(item)+'.');
    }
    if(b.selected!==item)await focusItem(b,item,ctx,true);
    clearPointer();
    const message=b.selected===item && b.current ? b.current : await b.preview(item);
    ctx.check();
    if(item.recovery || item.record)return status('Draft opened.');
    if(b!==box() || b.selected!==item)throw invalid();
    if(!message){
      if(b.limited)return ctx.tell('The mail provider is temporarily limiting requests. '+(item.preview?'Only the saved preview is available right now.':'Try opening the message again shortly.'));
      return ctx.tell('I couldn’t load the full email.');
    }
    position=item;
    if(op==='reply' || op==='forward')return compose(intent,b,ctx);
    await point(b.reader.querySelector('h1'),ctx.check);
    if(op!=='read')return ctx.tell(who(item,b)+'. '+subject(message).replace(/([^.!?])$/,'$1.'));
    const body=clean(message.text);
    await ctx.tell(body || 'There’s no readable text in this email.');
  }
  async function perform(intent,ctx,start){
    const {kind}=intent;
    const form=draft();
    if(kind==='submit')return submitDraft(intent.send,form,start);
    if(kind==='edit' || kind==='revise' || kind==='attach'){
      if(!form || form!==start?.draft || !start.version || start.version!==form.snapshot())fail('The draft changed. Please repeat that edit.');
      if(kind==='attach'){
        const ok=await form.attachSpaceFile(intent.file);
        ctx.check();
        if(!ok)fail('Select a unique, available file using Insert from Space.');
        return ctx.tell('Attached '+intent.file+'.');
      }
      if(kind==='revise'){
        status('Revising the draft…');
        const body=await scoutReviseBody(intent.direction,form.rich.innerText,form.to.value,assistantRoute(intent.direction),ctx.signal);
        ctx.check();
        if(form!==draft() || form.snapshot()!==start.version)fail('The draft changed. Please repeat that edit.');
        await fill(form,'rich',body,false,ctx);
        clearPointer();
        return ctx.tell('Revised the draft. Review the new wording before sending.');
      }
      const key=({body:'rich',message:'rich',recipient:'to'})[intent.field] || intent.field;
      await fill(form,key,intent.value,!!intent.append,ctx);
      clearPointer();
      return ctx.tell('Updated the draft.');
    }
    if(form || doc()?.querySelector('dialog[open]')){
      if(kind==='folder' && form)return status('Your draft is still open.');
      fail('Finish or close the open dialog before navigating.');
    }
    const b=await mailbox(ctx,intent);
    if(!b)return;
    if(kind==='review')return review(b,0,intent.count,ctx);
    if(kind==='more')return review(b,currentIndex(b)+1,5,ctx);
    if(kind==='item')return itemAction(intent,b,ctx);
    if(kind==='compose')return compose(intent,b,ctx);
    if(kind==='back'){
      b.back();
      return status('');
    }
    if(kind==='attachments'){
      const files=b.selected && b.reader.querySelector('.mail-files');
      if(!files)fail('Open an email with attachments first.');
      await point(files,ctx.check);
      return ctx.tell('Here are the attachments.');
    }
    if(kind==='scroll'){
      const target=b.selected?b.reader.querySelector(':scope > .mail-detail') || b.reader:b.split;
      const d=intent.direction;
      const top=d.endsWith('top')?0:d.endsWith('bottom')?target.scrollHeight:target.scrollTop+target.clientHeight*(d.endsWith('up')?-.8:.8);
      target.scrollTo({top,behavior:reduced.matches?'instant':'smooth'});
      return status('');
    }
    if(b.messages.length)await focusItem(b,b.messages[0],ctx);
    let line=b.folder==='inbox'?'Here’s your inbox.':'Showing '+b.folder+'.';
    if(intent.filter===1)line='Here are your unread emails.';
    if(kind==='sort')line=['Newest first.','Sorted by subject A–Z.','Sorted by subject Z–A.'][intent.sort];
    if(kind==='search' && intent.term)line='Results for '+intent.term+'.';
    await ctx.tell(b.failed?'Some mail couldn’t be loaded.':!b.messages.length?'No matching messages.':line);
  }
  function snapshot(){
    if(!inCall())return;
    const form=shown()?draft():null;
    return {turn,manual,focus:workflow.focus(),approval:pending,draft:form,version:form?.snapshot()};
  }
  // The model path still owns reasoning, connected actions and their approval
  // cards. This listener follows verified reads and writes for just this turn.
  function follow(start,text,source){
    const request=scoutLiveWorkflows.requestText(text);
    if(!scoutLiveWorkflows.usesVisibleControls(request) &&
      /\b(?:inbox(?:es)?|gmail|outlook|mailbox|mail|emails?|e-mails?)\b/i.test(request) &&
      !/\b(?:chat only|no screens?|without (?:showing|opening)|don['’]t (?:show|open)|do not (?:show|open))\b/i.test(text) &&
      /\b(?:show|see|open|screen|display|pull up|bring up|look at|go over|what|which|any|how many|review|check|summari[sz]e|find|draft|compose|write|read|send|search|prepare|make|create|reply|email me|email to|catch me up|brief me|who|when|go through)\b/i.test(request))show();
    start.live=workflow.follow(text,source);
    const key=turn,revision=manual;
    let chain=Promise.resolve();
    const valid=()=>key===turn && manual===revision && canRead() && !draft();
    // Supply only the selected message, and only for a question about
    // it. Do not persist the email body in the conversation or a file.
    const current=shown()?box()?.current:null;
    const refersToMail=/\b(?:(?:this|that|current|selected|open) (?:email|message|thread)|draft (?:a )?(?:response|reply))\b/i.test(text);
    const fromSelection=start.mail.focus==='Mail' &&
      /\b(?:(?:summari[sz]e|explain|reply to|turn|convert|use|based on|from) (?:it|this|that)|(?:look up|find|check) (?:the sender|his |her |their )|what (?:does|did|is) (?:it|this|that|he|she|the sender))\b/i.test(text);
    if(shown() && current && (source==='Mail' || refersToMail || fromSelection)){
      start.mailPage=()=>valid() && box()?.current===current ? {
        pageLabel:'Mail · '+current.subject,
        text:JSON.stringify({visiblePanes:views.displayed,from:current.from,subject:current.subject,body:current.text.slice(0,32000)})
      }:null;
    }
    if(/\b(?:draft|write|compose|make|prepare|create)\b.*\b(?:e-?mail|reply|response)\b/i.test(text) &&
       !/\b(?:chat only|in (?:the |this )?chat|preview only|just show|no changes|don['’]t save|do not save)\b/i.test(text) &&
       (/\be-?mail\b/i.test(text) || current)){
      start.mailDraft=reply=>{
        if(!valid() || !chat.mailAccess().actions || reply?.inlineKind!=='draft' || !reply.text)return;
        const source=reply.text.trim().replace(/^```draft\s*|\s*```$/g,'');
        const headers=/^(?:To:[ \t]*[^\n]*\n)?(?:Subject:[ \t]*([^\n]+)\n)?\s*/i.exec(source);
        const body=source.slice(headers[0].length);
        if(!body)return;
        const isReply=current && /\b(?:reply|response)\b/i.test(text);
        if(isReply && box()?.current!==current)return;
        // Ignore model-generated addressing and controls. Only a literal
        // user-specified address or Mail's own Reply target may populate To.
        const to=text.match(/\bto\s+([^\s,;<>]+@[^\s,;<>]+\.[\w-]+)\b/i)?.[1];
        run(async ctx=>{
          const b=await mailbox(ctx);
          if(!valid() || !chat.mailAccess()?.actions || (isReply && b.current!==current))return;
          await compose({kind:isReply?'item':'compose',op:isReply?'reply':null,body,
            subject:isReply?null:headers[1],to:isReply?null:to,generated:true},b,ctx);
        },true);
        return {...reply,text:[headers[1],body].filter(Boolean).join('\n')};
      };
    }
    start.mailEvent=event=>{
      if(!valid())return;
      chain=chain.then(()=>{
        if(!valid())return;
        return run(async ctx=>{
          if(event.type==='receipt'){
            const b=await mailbox(ctx,{...event,refresh:true});
            const item=b?.messages.find(m=>m.id===event.messageId);
            if(item)await focusItem(b,item,ctx);
          }else if(event.type==='search' && !event.page){
            await mailbox(ctx,{folder:'inbox',provider:event.provider,term:event.term,filter:event.unreadOnly?1:0});
          }else if(event.type==='hits'){
            const b=await mailbox(ctx);
            const hit=b.messages.find(item=>event.hits.some(h=>h.id===item.id && h.provider===item.provider && h.connectionId===item.connectionId));
            if(hit)await focusItem(b,hit,ctx);
          }
        },true);
      });
    };
  }
  function route(text,start,continueChat){
    if(!inCall() || !start.mail || start.decision || chat.status().decision)return false;
    if(scoutLiveWorkflows.noScreens(text) && !(views.open && /^(?:(?:please|scout|hey scout)[, ]+)*no (?:more )?screens(?: please)?[.!?]*$/i.test(text.trim()))){
      ++turn;stop();invalidate();workflow.changed();
      return false;
    }
    const command=scoutLiveWorkflows.normalize(text,views.displayed);
    const focused=shown() && workflow.focus()==='Mail';
    const requestedLayout=views.parse(command,workflow.focus());
    const presentation=(!requestedLayout?.views || requestedLayout.review) &&
      (scoutInline.callFormat(text) || scoutVisuals.requested(text,views.active.some(v=>scoutVisuals.slots.includes(v))));
    const parsed=presentation?null:scoutMailIntent(command,shown());
    // Generic "find" belongs to the focused pane. Never send a second
    // instruction, a pronoun or a CRM lookup as a provider search string.
    const local=parsed?.kind==='search' && (
      !focused && !/\b(?:mail|inbox|gmail|outlook|emails?)\b/i.test(command) ||
      !/["“]/.test(command) && /\b(?:then|and (?:look up|send|show|open|check|create|draft|summari[sz]e|tell|find|see|write)|his|her|their|the sender)\b/i.test(parsed.term)
    )?null:parsed;
    const named=presentation || local?.kind==='folder'?null:scoutMailOpenRequest(text,focused);
    const sequence=scoutLiveWorkflows.mailSequence(command);
    const prepared=!presentation && continueChat && !pending && !start.mail.approval && !start.work && !chat.status().work &&
      !start.mail.draft && workflow.prepare(command);
    const navigation=requestedLayout?.drop?null:prepared || sequence || workflow.plan(command);
    // An explicit layout such as “show only Mail” wins over a bare label.
    const proposed=presentation?null:navigation || workflow.suggest(command,requestedLayout);
    const layout=requestedLayout?.drop?requestedLayout:!navigation && named && (!named.match.label || proposed?.review)?null:proposed;
    // Two spoken commands may be captured before either transcript arrives.
    // Only a named addition can be rebased onto the preceding visible layout.
    // Never carry an approval, ordinal or edit across turns.
    const append=start.microphone && layout?.additive && !layout.review && views.open &&
      !start.mail.approval && !pending && !busy && !start.work && !chat.status().work;
    if((start.mail.turn!==turn && !append) || start.mail.manual!==manual){
      if(views.open || start.mail.approval){status('The view changed. Please repeat your request.');return true;}
      return false;
    }
    const cmd=text.trim().toLowerCase().replace(/[.!?]+$/,'').replace(/^(?:hey )?scout,? /,'');
    if(pending && (cmd==='cancel' || cmd==='no' || cmd==='confirm '+pending.label.toLowerCase())){
      if(start.mail.approval===pending)decide(pending,cmd.startsWith('confirm '));
      return true;
    }
    if(shown() && /^confirm (send|save draft|star|unstar|archive|unarchive|mark read|mark unread|delete|pin|unpin)$/.test(cmd)){
      status('Ask for the action again to review it first.');
      return true;
    }
    if(!pending && !busy && !start.work && !chat.status().work && !start.mail.draft && canRead() && !chat.status().away){
      if(guide.route(cmd)){
        ++turn;invalidate();hidePanel();workflow.changed();return true;
      }
      const answer=views.replay(cmd,()=>chat.visualHistory?.() || [],text.trim().replace(/^(?:hey )?scout,? /i,''));
      if(answer!==undefined){
        ++turn;stop();invalidate();hidePanel();workflow.changed();
        frame=views.mail;
        if(answer)void say(answer);
        else status('');
        return true;
      }
    }
    const returnTo=/^(?:(?:go |take me |come )?back|return)(?: to (?:the |my )?(inbox|mail|email list|emails|messages|conversations|chats|list|docs|charts|sheets))?$/.exec(cmd);
    if(returnTo && !pending && !busy && !start.work && !chat.status().work && canRead() && !chat.status().away){
      const target=returnTo[1];
      const name=!target || target==='list'?workflow.focus():
        /^(?:messages|conversations)$/.test(target)?'Messages':
        /^(?:inbox|mail|email list|emails)$/.test(target)?'Mail':scoutLiveViews.identify(target);
      if(views.back(name)){
        ++turn;stop();hidePanel();status('');
        return true;
      }
    }
    if(navigation?.stop && !pending && !chat.status().work){
      stop();workflow.changed();status('');return true;
    }
    // Dismissing a pane revokes pending approval through changeViews.
    // The unsent editor stays protected and can be reopened in this call.
    if(layout && !layout.drop && !navigation?.stop && !canRead() && !chat.status().away && !layout.review){
      status('To open workspace views, choose Entire workspace and current page in Scout.');
      return true;
    }
    if(layout && !navigation?.stop && (canRead() || layout.drop && layout.views.every(v=>views.active.includes(v))) &&
        !chat.status().away && (!layout.review || (!start.work && !chat.status().work))){
      if(busy){status('Waiting for Mail to confirm the change.');return true;}
      const note=changeViews(layout);
      if(!note && layout.search){
        const search=scoutMailIntent(layout.search,true);
        if(search?.kind==='search')run(ctx=>perform(search,ctx,start.mail),false,search);
        return true;
      }
      if(!note && layout.actions){
        const key=turn,revision=manual;
        workflow.execute(layout,say,selected=>{
          const message=layout.source==='Mail'?box()?.current:null;
          const valid=()=>key===turn && manual===revision && selected() && canRead() && !pending &&
            !chat.status().away && !chat.status().decision && !chat.status().work &&
            (layout.source!=='Mail' || message && shown() && box()?.current===message);
          if(!valid())return;
          follow(start,text,layout.source);
          continueChat(valid);
        });
        return true;
      }
      if(!note && layout.review){
        // Layout is local. Let the existing workspace agent answer the question.
        follow(start,text);
        return false;
      }
      if(!note && layout.views?.length)void say('Showing '+new Intl.ListFormat('en').format(layout.views.map(views.label))+'.');
      return true;
    }
    let intent=named || local;
    // A bare title is meaningful only in the current Mail view. Do not turn
    // unrelated navigation into an external search.
    if(!intent && focused && !presentation){
      const direct=/^(open|read|click(?: on)?) (?:the |my )?(.+?)[.!?]*$/i.exec(scoutMailReadCommand(command));
      const label=direct?.[2].replace(/ one$/i,'');
      if(label && scoutMailMatches(box()?.messages || [],{label}).length)
        intent={kind:'item',op:/^read/i.test(direct[1])?'read':'open',match:{label},local:true};
    }
    if(shown() && draft()){
      const edit=scoutMessageEdit(text);
      if(edit?.body!=null)intent={kind:'edit',field:'body',value:edit.body};
      else if(edit?.file && !edit.replace)intent={kind:'attach',file:edit.file};
      else if(!intent && !edit && scoutReviewCommand(text)==='revise')intent={kind:'revise',direction:text};
    }
    if(intent?.kind==='close'){close();status('');return true;}
    // A previous spoken answer may still be finishing when the user asks
    // to see Mail. Read-only navigation does not need a new model turn.
    const reading=['folder','review','search'].includes(intent?.kind) ||
      (intent?.kind==='item' && ['open','read'].includes(intent.op));
    if(chat.status().away || (!reading && (chat.status().work || start.work)))return false;
    ++turn;
    invalidate();
    if(!canRead())return false;
    if(busy){status('Waiting for Mail to confirm the change.');return true;}
    if(!intent || (intent.kind==='edit' && !draft())){
      follow(start,text);
      return false;
    }
    if(intent.kind==='pause'){status('');return true;}
    if(['attach','revise','edit','submit','compose'].includes(intent.kind) || ['reply','forward'].includes(intent.op)){
      if(!chat.mailAccess().actions){status('Enable workspace actions to draft mail with Scout.');return true;}
    }
    workflow.changed('Mail');
    hidePanel();
    status(shown()?'':'Opening Mail…');
    // Reserve the pane before starting asynchronous Mail loading, so
    // immediately following split requests see it in the active layout.
    if(reading && !shown() && !show(intent))return true;
    run(ctx=>perform(intent,ctx,start.mail),false,intent);
    return true;
  }
  function sync(state){
    if(!surface.isConnected)return;
    if(state.away || !chat.mailAccess()){close(true);return;}
    if(pending && (!pending.valid() || state.work || !chat.mailAccess()?.actions))invalidate();
    const panel=dialog.querySelector('.voice-panel');
    surface.inert=!panel.hidden && panel.getClientRects().length>0 && !panel.classList.contains('voice-receipt');
    if(surface.inert)clearPointer();
  }
  function suspend(){
    if(!views.open || views.suspended)return;
    ++turn;stop();invalidate();
    views.suspend();
  }
  function resume(){
    if(!views.suspended)return;
    if(!canRead() || chat.status().away){close(true);return;}
    views.resume();
    workflow.resume();
  }
  function resize(){
    if(dialog.dataset.view==='Minimize'){
      if(guide.active)stopSpeaking();
      invalidate();
    }
    if(views.open)views.resize();
  }
  function showing(reply){
    const panes=views.displayed.map(name=>views.frame(name)?.contentWindow);
    const links=reply.links || [];
    if(!links.every(link=>!link.record && !link.taskId && panes.some(win=>win?.scoutFileContext?.()?.id===link.id)))return false;
    const inline=reply.id && panes.find(win=>win?.document.querySelector('.scout-output-inline')?.dataset.reply===reply.id);
    if(reply.webCitations?.length)return !!inline?.document.querySelector('.scout-output-inline .voice-sources a');
    return links.length>0 || !!inline;
  }
  function narrate(reply){
    if(!reply.guidedViews?.length)return false;
    const expected=turn,stamp=manual,id=++narrationId,until=performance.now()+6000;
    const ready=()=>{
      if(id!==narrationId || !canRead() || turn!==expected || manual!==stamp || signal.aborted || chat.status().away)return;
      const names=reply.guidedViews.filter(v=>views.visible(v));
      if(names.length && names.every(v=>views.frame(v)?.contentDocument?.querySelector('.scout-visual')?.dataset.reply===reply.id)){
        guide.explain(names,reply.guidedPause);return;
      }
      if(performance.now()<until)requestAnimationFrame(ready);
      else status('The walkthrough is waiting for the views to open.');
    };
    ready();return true;
  }
  return {route,stop,snapshot,close,sync,suspend,resume,resize,rememberMail,showing,narrate,
    get guiding(){return guide.active;},
    exitFile:views.exitFile,restoreFile:views.restoreFile,get open(){return views.open;}};
};

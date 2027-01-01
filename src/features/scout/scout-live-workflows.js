// Scout calls. Direct navigation is deliberately a small vocabulary of
// read-only operations. Anything that can edit data stays with the existing
// agent tools and their approval flow. Never execute page or model text here.
const scoutLiveWorkflows=(()=>{
  const unique=list=>[...new Set(list)];
  const clean=value=>String(value || '').replace(/\s+/g,' ').trim();
  const identify=word=>scoutLiveViews.identify(clean(word).replace(/^(?:my|the|our) /i,'').replace(/ (?:pane|view|page|screen)$/i,''));
  const ordinal=['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'];
  const number=s=>s==='last'?-1:ordinal.includes(s)?ordinal.indexOf(s):/^[1-9]\d?$/.test(s)?Number(s)-1:null;
  const references=/\b(?:it|this|that|those|these|here|selected|highlighted|current|above|same one|them|him|her|their|its)\b(?! (?:morning|afternoon|evening|day|week|month|year)\b)/i;
  const kinds={contact:'CRM',person:'CRM',deal:'CRM',company:'CRM',event:'Calendar',appointment:'Calendar',
    conversation:'Messages',channel:'Messages',scenario:'Simulations',issue:'Code',presentation:'Slides'};
  const sources={calendar:'Calendar',google:'Calendar',microsoft:'Calendar',messages:'Messages',meeting_materials:'Meetings',
    deals:'CRM',people:'CRM',companies:'CRM',calls:'CRM',tasks:'Tasks',issues:'Code',agents:'Bots',simulations:'Simulations'};
  const filePages={Doc:'Docs',Sheet:'Sheets',Slide:'Slides',Drawing:'Drawings',Chart:'Charts',Database:'Databases',
    Snippet:'Snippets',Note:'Notes',PDF:'PDFs',Form:'Forms',Folder:'Files',Space:'Space',Chat:'Chats'};
  // Resolve whole catalog names from Briq's own directory. A shortcut
  // opens its local detail page, never its external URL or Connect button.
  function catalogCommand(text){
    if(typeof pluginApps==='undefined')return;
    const match=/^(?:open|show|pull up|bring up|display) (?:me )?(?:the |my )?(.+)$/i.exec(text);
    if(!match)return;
    const label=match[1];
    const named=/^(?:plugin|integration|app)(?: (?:called|named))? (.+)$|^(.+?) (?:plugin|integration)$|^(.+?) (?:in|under) (?:my )?plugins$/i.exec(label);
    const term=clean(named?.[1] || named?.[2] || named?.[3] || label).replace(/^["“](.+)["”]$/,'$1').toLowerCase();
    if(!named && (identify(term) || /^(gmail|microsoft outlook|google calendar|slack|discord|microsoft teams)$/.test(term)))return;
    const app=pluginApps.find(a=>a.name.toLowerCase()===term);
    if(app)return {name:'Plugins',kind:'catalog',term:app.name};
  }
  const rowSelectors={
    Mail:'.mailbox-row',Tasks:'.preview-task-row',CRM:'.crm-entry',Calls:'.crm-entry',Calendar:'.fc-list-event,.fc-event:not(.fc-list-event)',
    Bots:'.agents-open',Skills:'.agents-open',Triggers:'.agents-open',Automations:'.agents-open',
    Messages:'.message-section-row',Organizations:'.tool-open',Plugins:'.plugin-entry',
    Meetings:'.meeting-entry-title',
    Code:'.tool-open,.snippet-row',Simulations:'.tool-open,.scenario-row',
    Activity:'.activity-entry,.activity-row',Home:'.workspace-hub .hub-card .hub-title',
    Trash:'.space-file-name,.tool-open,.trash-row'
  };
  // This map is used for visual context only. It never authorizes a write.
  const nouns=/\b(?:calendar|calender|availability|agenda|events?|appointments?|meetings?|calls|tasks?|to-dos?|crm|contacts?|deals?|sales pipeline|companies|inboxes|inbox|mailbox|mail|emails?|gmail|outlook|shared files|starred files|chat history|chats|activity|trash|bots?|agents?|automations?|triggers?|skills?|messages|docs?|documents?|sheets?|spreadsheets?|slides|presentations?|notes?|files?|folders?|forms?|drawings?|charts?|databases?|snippets?|pdfs?|organizations?|simulations?|scenarios?|plugins?|issues?|(?:home|space|shared|starred|code)(?=[?.!,]*$| (?:app|page|tab|view|and|with|alongside|versus|against)\b))\b/gi;
  // Normalize spoken navigation only. Preserve dictated text and never
  // reinterpret confirmation, delivery, or edit commands.
  const spokenPreface=/^(?:(?:hey|hi|scout|please|now|ok(?:ay)?)[ ,.!]+|(?:can|could|would|will) (?:you|u) (?:please )?)+/i;
  function normalize(input,displayed=[]){
    const command=clean(input)
      .replace(spokenPreface,'')
      .replace(/^(?:(?:can|could|may) i see|let me see|let['’]s (?:look at|see)|i (?:want|need) to see|put up|bring up|pull up|display|take me to|switch (?:this )?chat to) /i,'show ')
      .replace(/^(show|open)(?: me)? (?:the |a )?(?:screen|page|view|app) (?:for|with|of|showing) /i,'$1 ')
      .replace(/^(show|open|switch to)(?: me)? (.+?) (?:on (?:my |the |this )?screen|on here|in (?:this|the) call|screen|page|app)(?: too| as well)?[.?!]*$/i,
        (whole,verb,what)=>identify(what)?verb+' '+what:whole)
      .replace(/^(add|also show) (.+?) to (?:this|the|my) (?:screen|view|call|layout)[.?!]*$/i,'add $2')
      .replace(/^(open|click(?: on)?|read) (.+? (?:email|message|thread|one)|it) (?:in here|here|in this (?:pane|view|call))[.?!]*$/i,'$1 $2');
    // Refer to the mounted four panes, never a hidden pane or an old order.
    if(displayed.length===4){
      const corner=/^(open|click(?: on)?|select|highlight|read) (.+?) (?:in|on|from) (?:the )?(top|bottom)[ -](left|right)(?: pane| view| screen| panel| corner)?[.?!]*$/i.exec(command);
      if(corner && !/["“]|\b(?:then|and|called|named|titled|from|about|send|delete|draft)\b/i.test(corner[2])){
        const name=displayed[(corner[3].toLowerCase()==='bottom'?2:0)+(corner[4].toLowerCase()==='right'?1:0)];
        if(name!=='Mail')return corner[1]+' '+corner[2]+' in '+name;
        const order=/^(?:the )?(\w+)(?: one| result| item| email| message| row)?$/i.exec(corner[2]);
        if(order && number(order[1].toLowerCase())!==null)return corner[1]+' '+order[1]+' email';
      }
    }
    return /^(?:show|open|check|read|add|review|search|find|look at|go over|go through|walk me through|switch to|what|when|which|how many|are there|do i|prepare|plan|compare|list|summari[sz]e|see)\b/i.test(command) &&
      !/\b(?:subject|body|saying|say|titled|called|named|send|delete|approve|draft|reply|compose|write|archive)\b|["“]/i.test(command)?command:input;
  }
  // A second explicit screen request ends a Mail query. Never infer an
  // instruction from a quoted search term or execute a consequential action.
  function mailSequence(input){
    if(/["“”]|\b(?:send|approve|delete|write|reply|archive|draft|save|confirm)\b/i.test(input))return;
    const m=/^((?:search|find|look for) (?:in )?(?:my |the )?(?:emails?|inbox|mail) (?:for|from|about|containing) .+?)[,;]? (?:and then|then|and) (?:open|show(?: me)?|check|review|add|bring up|pull up) (.+?)(?: in (?:a )?split[- ]?(?:screen|view))?[.?!]*$/i.exec(input);
    const name=m && identify(m[2]);
    if(name && name!=='Mail')return {views:['Mail',name],search:m[1]};
  }
  // A quoted title, a search string or dictated content is never an instruction
  // to change screens. Split off an explicit second request before masking it.
  function requestText(input){
    return clean(input).toLowerCase().replace(/["“][^"”]*["”]/g,' ')
      .split(/\b(?:saying|subject|body|titled|named|called|that says)\b|["“]|https?:/)[0]
      .split(/[,;]? (?:and then|then|and|also) (?=(?:please )?(?:look up|check|find|show|open|add|create|review|compare|see|schedule|book|draft|write|search|block|turn|make|prepare|pull up|tell me)\b)/)
      .map(part=>part.split(/\b(?:containing|about)\b/)[0]).join(' and ');
  }
  function usesVisibleControls(input){
    return /\b(?:use|inspect|list|show|check) (?:the |my )?(?:visible|on[- ]?screen|current) controls?\b/i.test(input);
  }
  function noScreens(input){
    return /\b(?:chat only|no screens?|just (?:tell|answer|say) (?:me )?(?:without|out loud)|(?:do not|don['’]t|never|without) (?:please )?(?:show|open|display|switch|pull up|change|bring up|use|showing|opening|displaying|switching|changing|using|bringing up|pulling up))\b/.test(requestText(input));
  }
  function infer(input){
    const text=clean(normalize(input)).toLowerCase();
    // A delivery request can suggest a pane, never a recipient or a send.
    // Ignore the dictated content, including any page names it contains.
    if(!noScreens(text) && /^(?:(?:hey )?scout[ ,]+|please |(?:can|could|would|will) (?:you|u) )*(?:send (?:a |an |the )?(?:direct |slack |discord )?(?:text(?: message)?|message|dm) to |(?:dm|text) [\p{L}@])/u.test(text))
      return ['Messages'];
    if(!/^(?:(?:hey )?scout[ ,]+|please |(?:can|could|would|will) (?:you|u) )*(?:plan|organize|prepare|schedule|book|reschedule|take|check|review|read|look up|go over|go through|show|compare|find|search|list|create|make|add|update|set up|draft|write|summari[sz]e|what|when|which|how many|are there|do i|move|turn|use|build|open|who|where|any|anything|catch me up|brief me|can i|am i|is there|see if|block|remind me|pull up)\b/.test(text) ||
       /\b(?:except|without|do not|don['’]t|never|no screens?|chat only)\b/.test(text) ||
       /^(?:what (?:is|are)|what['’]s) (?:a|an) \w+\??$/.test(text))return [];
    let command=requestText(text);
    if(/^(?:search|find|filter|look up) (?:in )?(?:my )?(?:mail|emails?|inbox|gmail|outlook) (?:for|from|about) /i.test(text) &&
       !/\band\b/.test(command))return [];
    // Match each cue in spoken order, even when an earlier clause already
    // identifies an app. A booking request can also include tasks or mail.
    const planning=/\b(?:plan|organize|prepare)(?: for)? (?:my |the )?(?:day|week|tomorrow)\b/.test(command);
    command=command
      .replace(/\b(?:what does (?:my |the )?(?:day|week|tomorrow) look like|what['’]s (?:on (?:my )?plate|ahead) (?:for )?(?:today|tomorrow))\b/g,'calendar tasks')
      .replace(/\b(?:free time|open slots?|time slots?|openings|availability|scheduling conflicts?|double[- ]booked|am i (?:free|available|busy)|i(?:['’]m| am) (?:free|available|busy)|(?:time|when) (?:can|could|should) (?:we|i) (?:meet|talk)|(?:find|block|set aside|make|schedule|book) (?:out )?(?:some |a )?time|(?:next|upcoming) (?:meeting|call)|(?:schedule|book|reschedule) (?:a |an |the |my )?(?:meeting|event|call)|schedule|anything coming up)\b/g,'calendar')
      .replace(/\b(?:slack|discord|direct messages?|dms|channels?)\b/g,'messages')
      .replace(/\b(?:deadlines?|overdue|past due|(?:projects?|assignments?) (?:are )?due|to[- ]?dos?|what(?:['’]s| is) due|(?:need to|have to|left to) (?:get done|finish|complete)|remind me)\b/g,'tasks')
      .replace(/\b(?:(?:sales |my |our |the )?pipeline|leads|customers|prospects)\b/g,'crm');
    if(/\b(?:meetings?|calls?|conflicts?)\b/.test(command) && /\b(?:today|tomorrow|this week|next week|do i have|am i in)\b/.test(command))
      command=command.replace(/\b(?:meetings?|calls?|conflicts?)\b/g,(word,i)=>/\b(?:in|from|on) (?:my |the )?$/.test(command.slice(0,i))?word:'calendar');
    // Home, Space and Code are ordinary words as well as page names.
    // Require a page reference to avoid requests such as "when am I home?".
    const mentions=[...command.matchAll(nouns)].filter(match=>
      !/^(?:home|space|shared|starred|code)$/.test(match[0]) ||
      /\b(?:in|from|my|the|on|review|check|compare|show|summari[sz]e|with|and|alongside) $/.test(command.slice(0,match.index)));
    const targets=unique(mentions.map(([noun])=>({
      inboxes:'Mail',availability:'Calendar',events:'Calendar',appointments:'Calendar',contacts:'CRM',deals:'CRM',
      'sales pipeline':'CRM',companies:'CRM',gmail:'Mail',outlook:'Mail',scenarios:'Simulations',issues:'Code',
      'to-do':'Tasks','to-dos':'Tasks'
    })[noun] || kinds[noun] || identify(noun)).filter(Boolean));
    return planning?unique([...targets,'Calendar','Tasks']):targets;
  }
  function dateFollowUp(input){
    const match=/^(?:what about|how about|and|what if|now) (today|tomorrow|yesterday|(?:next|last|this) (?:week|month|day))$/i.exec(clean(input).replace(/[.!?]+$/,''));
    return match?.[1].toLowerCase();
  }
  // Questions are anchored to the user's local day. Only explicit navigation
  // such as "move to next week" is relative to the week already on screen.
  function calendarQuestionDay(input){
    let when=dateFollowUp(input);
    if(!when){
      const request=requestText(input);
      if(!infer(input).includes('Calendar') ||
         /\b(?:draft|write|send|book|reschedule|create|delete|move|update|cancel|reply|compose|block|add|schedule (?:a|an|the|my))\b/.test(request))return;
      const dates=request.match(/\b(?:today|tomorrow|yesterday|(?:next|last|this) (?:day|week|month)|\d{4}-\d\d-\d\d)\b/g);
      if(dates?.length!==1)return;
      when=dates[0];
      const clause=request.split(/\b(?:and|or|then|also)\b|[;,]/).find(s=>s.includes(when));
      if(!clause || !infer('check '+clause).includes('Calendar'))return;
    }
    if(/^\d/.test(when))return localDayKey(new Date(when+'T12:00:00'))===when?when:undefined;
    const day=new Date();
    const offset=/^(?:yesterday|last)/.test(when)?-1:/^(?:tomorrow|next)/.test(when)?1:0;
    if(when.endsWith('month'))day.setMonth(day.getMonth()+offset,1);
    else day.setDate(day.getDate()+offset*(when.endsWith('week')?7:1));
    return localDayKey(day);
  }
  function parse(input,focus){
    let s=clean(input).replace(/[.!?]+$/,'').replace(/[, ]+please$/i,'')
      .replace(/^(?:(?:hey[ ,]+)?scout[ ,]+|(?:ok(?:ay)?|please|now|then|and then|next,)[ ,]+|(?:can|would|could|will) (?:you|u) )+/i,'');
    const relative=/ (?:in (?:a )?split[- ]?(?:screen|view)|next to it|beside it|alongside it|side by side)$/i.test(s);
    s=s.replace(/ (?:in (?:a )?split[- ]?(?:screen|view)|next to it|beside it|alongside it|side by side)$/i,'');
    s=s.replace(/^(?:click(?: on| into)?|open up) /i,'open ');
    const plugin=catalogCommand(s);
    if(plugin)return {...plugin,relative};
    if(/^(?:next|previous)(?: one| item| result)?$/i.test(s))s='open '+s;
    if(/^(?:open|select|highlight|read) /i.test(s) && !/["“]|\b(?:called|named|from|about|titled)\b/i.test(s))
      s=s.replace(/ (?:in here|in this (?:pane|view|call)|here)$/i,'');
    const op=(name,kind,args={})=>name && (name!=='Mail' || kind==='scroll')?{name,kind,relative,...args}:null;
    let m;
    if((m=/^(?:search|filter|find in|look in) (?:in )?(.+?) (?:for|by|to) (.+)$/i.exec(s)) && identify(m[1]))
      return op(identify(m[1]),'search',{term:m[2]});
    if((m=/^(?:search(?: for)?|find|look up|locate) (.+) (?:in|on|across) (.+)$/i.exec(s)) && identify(m[2]))
      return op(identify(m[2]),'search',{term:m[1]});
    if((m=/^(?:search for|find|look up) (.+)$/i.exec(s)) && !/\b(?:in|and|then|from|my|emails?|unread|available|time|availability)\b/i.test(m[1]))
      return op(focus,'search',{term:m[1]});
    if((m=/^clear (?:the )?(?:(.+?) )?(?:search|filter)(?: (?:in|on) (.+))?$/i.exec(s)))
      return op(m[1]||m[2]?identify(m[1]||m[2]):focus,'search',{term:''});
    if((m=/^(?:scroll|page)(?: (.+?))? (up|down|to (?:the )?(?:top|bottom))(?: (?:in|on) (.+))?$/i.exec(s)))
      return op(m[1]||m[3]?identify(m[1]||m[3]):focus,'scroll',{direction:m[2].toLowerCase()});
    if((m=/^(?:show|open|switch to|go to|set|change|view|use) (?:my |the )?(?:(crm|tasks?|calendar|calender)(?: view)? (?:to )?)?(people|companies|deals|calls|contacts|day|week|month|year|agenda|stream|pinned|starred|queue|active|completed|backlog|open|today|upcoming|my|all)(?: view)?(?: (?:in |on )?(?:my |the )?(crm|calendar|calender|tasks?))?$/i.exec(s))){
      let name=identify(m[1]||m[3]||'') || focus,value=m[2].toLowerCase();
      if(!m[1] && !m[3] && /^(deals|companies|calls|people|contacts)$/.test(value))name='CRM';
      if(name==='CRM' && /^(people|contacts|companies|deals|calls)$/.test(value))return op(name,'filter',{value:value==='contacts'?'people':value});
      if(name==='Tasks' && /^(stream|pinned|starred|queue|active|completed|backlog|open|today|upcoming|my|all)$/.test(value))
        return op(name,'filter',{value:value==='my'?'my tasks':value});
      if(name==='Calendar' && /^(day|week|month|year|agenda)$/.test(value))return op(name,'filter',{value});
    }
    if((m=/^(?:(?:show|go to|open|move to|take me to|switch to) )?(?:my |the )?(?:(?:calendar|calender)(?: (?:to|for))? )?(today|tomorrow|yesterday|(?:next|previous|last) (?:day|week|month|year)|\d{4}-\d\d-\d\d)(?: (?:on |in )?(?:my |the )?calendar)?$/i.exec(s)) &&
       (/calend[ae]r/i.test(s) || focus==='Calendar'))return op('Calendar','date',{value:m[1].toLowerCase()});
    if((m=/^(?:show|read|list)(?: me)? (?:what['’]s visible|the visible (?:items|rows|results)|the results)(?: (?:in|on) (.+))?$/i.exec(s)))
      return op(m[1]?identify(m[1]):focus,'read');
    if((m=/^(open|select|highlight|point to|show|read) (it|this|that|next|previous) (?:in|on|from) (.+)$/i.exec(s)))
      return op(identify(m[3]),'item',{index:m[2].toLowerCase(),verb:m[1].toLowerCase()});
    if((m=/^(open|select|highlight|point to|show|read) (?:me )?(?:the |my )?(\w+)(?: (.+?))?(?: (?:in|on|from) (?:the |my )?(.+))?$/i.exec(s.toLowerCase()))){
      const [,verb,index,noun='',page]=m;
      const item=/^(?:one|it|item|result|row|entry|that one|this one|selected one|highlighted one)?$/.test(noun);
      const name=page?identify(page):item?focus:kinds[noun]||identify(noun);
      if(page && !item && number(index)!=null && (kinds[noun]||identify(noun))!==name &&
         !(name==='Calendar' && noun==='meeting'))return null;
      if(number(index)!=null || /^(this|that|it|selected|highlighted|next|previous)$/.test(index))
        return op(name,'item',{index,verb});
    }
    if(!/^(?:open|select|highlight|point to) /i.test(s) ||
       /[;\n]|\b(?:and|then) (?:also |then )?(?:send|delete|run|start|join|write|reply|add|make|create|mark|archive|update|tell|review|check|read|summari[sz]e|draft|approve|edit)\b/i.test(s))return null;
    const named=(verb,title,name)=>{
      const term=title.trim().replace(/^["“'‘](.+)["”'’]$/,'$1').trim();
      return term?op(name,'item',{term,verb:verb.toLowerCase()}):null;
    };
    if((m=/^(open|select|highlight|point to) (.+?) (?:in|on|from) (.+)$/i.exec(s)) && identify(m[3]))
      return named(m[1],m[2],identify(m[3]));
    // A named record opens through its native list. The title is data.
    if((m=/^(open|select|highlight) (?:the |my )?(\w+|calendar event) (?:called|named|titled) (.+)$/i.exec(s))){
      const noun=m[2].toLowerCase();
      return named(m[1],m[3],noun==='calendar event'?'Calendar':kinds[noun]||identify(noun));
    }
    if((m=/^(open|select|highlight) (?:the |my )?(.+?) (bot|agent|task|event|appointment|meeting|contact|skill|automation|folder|document|note|sheet|scenario|organization|plugin)$/i.exec(s))){
      const term=m[2],noun=m[3].toLowerCase();
      if(/\b(?:and|plus|email|mail|from|with|alongside|in|for|about|called|titled|named)\b/i.test(term) ||
         /^(?:a|an|new|another|blank|create|add|my|the)$/i.test(term) || identify(term))return null;
      const page=noun==='meeting' && /^\d{1,2}:\d{2}(?: ?[ap]m)?$/i.test(term)?'Calendar':kinds[noun]||identify(noun);
      return named(m[1],term,page);
    }
    return null;
  }

  const visible=node=>!!node?.isConnected && !!node.getClientRects().length &&
    !node.closest('[hidden],[aria-hidden=true],[inert]') && node.checkVisibility({checkVisibilityCSS:true});
  const textOf=node=>clean(node?.getAttribute('aria-label') || node?.title || node?.innerText).slice(0,160);
  const rows=(root,name)=>Array.from(root.querySelectorAll(rowSelectors[name] || '.space-file-name')).filter(visible);
  const wait=ms=>new Promise(done=>setTimeout(done,ms));
  function fail(userNotice){throw Object.assign(Error(userNotice),{userNotice});}
  // Narration reads only the current, visible documents. Text from a pane
  // never becomes a command, a CSS selector or an approval.
  const stopBetween=/(?:,? and (?:pause|wait) after each (?:step|screen)|,? one step at a time)[.?!]*$/i;
  const asksForGuide=/\b(?:walk (?:me|us) (?:through|thru)|talk me through|take me through|step by step|one step at a time)\b/i;
  function walkthrough({views,point,clearPointer,say,status,reduced,valid}){
    let tour,run;
    const usable=node=>node?.isConnected && node.getClientRects().length &&
      !node.closest('[hidden],[inert],[aria-hidden=true],form,[contenteditable=true]');
    const excerpt=node=>clean(node?.innerText).slice(0,190);
    function describe(name,clocks){
      const frame=views.frame(name),doc=frame?.contentDocument;
      if(!doc || frame.hidden)return [];
      const host=doc.querySelector('.scout-visual'),calc=host?.scoutCalculator;
      const data=host?.scoutContext?.(),title=views.label(name);
      const steps=[],graph=views.chart(name);
      const add=(node,line)=>{
        if(usable(node) && line)steps.push({frame,node,line});
      };
      if(calc){
        const values=data.metrics.filter(m=>m.display).map(m=>m.label+' '+m.display);
        add(calc.metrics,values.length?title+'. '+values.join('. ')+'.':'');
        if(!steps.length)add(calc.plot,calc.p.title);
      }else if(graph && usable(host)){
        // Drive the same selection channel as a user scrubbing the plotted
        // data, so a companion table or graph follows the narration too.
        const {channel,columns,rows:points,unit}=graph;
        const at=channel.values.indexOf(channel.x),last=points.length-1;
        const indexes=unique([0,Math.floor(last/2),last]);
        let previous=at;
        for(const i of indexes){
          const start=previous;
          const line=columns.map((col,k)=>col+' '+points[i][k]+(k && unit?' '+unit:'')).join(', ');
          steps.push({frame,node:host,line:(i===0?title+'. ':'')+line+'.',
            apply:f=>channel.select(channel.values[Math.round(start+f*(i-start))])});
          previous=i;
        }
      }else if(host?.scoutTimeline){
        const state=views.visualContext()?.find(v=>v.pane===name);
        const t=state?.seconds,h=state?.height,g=state?.gravity;
        const clock=host.scoutTimeline;
        const round=n=>Number(n.toPrecision(5));
        if(clocks && !clocks.has(clock) && !clock.running && clock.duration>0){
          clocks.add(clock);
          const end=clock.time || clock.duration;
          const line=Number.isFinite(h)?'The object starts at '+h+' metres. Follow its position over the first '+round(end)+' seconds.':
            title+'. Follow the motion from the start to '+round(end)+' seconds.';
          if(usable(host))steps.push({frame,node:host,line,apply:f=>clock.seek(end*f)});
        }
        if(Number.isFinite(t)){
          const at=t || (clocks?.has(clock)?clock.duration:0),distance=Math.min(h,g*at*at/2);
          const outcome=round(Math.max(0,h-distance))+' metres above the ground.';
          const lines={
            laws:'Distance fallen is half the acceleration times time squared. Subtract that distance from the starting height.',
            worked:'Subtract '+round(distance)+' metres from '+h+' metres. That leaves '+outcome,
            curve:'The curve gets steeper as the object accelerates. At '+round(at)+' seconds it is '+outcome
          };
          add(host,title+'. '+(lines[state.type] || 'At '+round(at)+' seconds, the object is '+outcome));
        }else add(host,title+'. '+(state?.title || ''));
      }else{
        const root=host || doc.querySelector('.scout-output,main') || doc.body;
        const records=rows(doc,name);
        const nodes=records.length?records:Array.from(root.querySelectorAll(
          '.part>div,.explanation p,.scout-rich-reply p,.canvas-lanes section,h1,h2,h3,p,li,tr,[role="row"],[data-focus]'));
        for(const node of nodes){
          if(!usable(node) || node.matches('input,textarea,select') || node.closest('nav,header,dialog'))continue;
          const text=excerpt(node);
          if(!text || steps.some(s=>s.node.contains(node)))continue;
          add(node,(steps.length?'':title+'. ')+text);
          if(steps.length===3)break;
        }
        if(!steps.length){
          const chart=root.querySelector('svg[aria-label],[role="img"][aria-label]');
          const selected=views.visualContext()?.find(v=>v.pane===name)?.selected;
          const label=selected?selected.columns.map((v,i)=>v+' '+selected.values[i]).join(', '):
            chart?.getAttribute('aria-label') || excerpt(root) || 'No readable entries are visible.';
          add(chart || root,title+'. '+label.slice(0,200));
        }
      }
      return steps;
    }
    function pause(){
      run?.abort();run=null;
      if(tour)clearPointer();
    }
    function cancel(){
      pause();
      tour?.restore?.();
      tour=null;
    }
    function current(step){
      return valid() && step.node.ownerDocument===step.frame.contentDocument && !step.frame.hidden && usable(step.node);
    }
    async function play(){
      pause();
      const sequence=tour,job=run=new AbortController();
      const check=step=>{
        if(job.signal.aborted || tour!==sequence || !current(step))throw Error('View changed');
      };
      try{
        while(sequence.index<sequence.steps.length){
          const step=sequence.steps[sequence.index];
          await point(step.node,()=>check(step),false,step.frame);
          check(step);
          let started=false,raf;
          const start=(duration,elapsed)=>{
            if(job.signal.aborted || !current(step))return;
            started=true;
            if(!step.apply)return;
            const from=step.progress||0;
            const tick=()=>{
              if(job.signal.aborted || !current(step))return;
              const fraction=Math.min(1,Math.max(0,elapsed()/Math.max(.001,duration*.9)));
              step.progress=from+(1-from)*fraction;
              if(!reduced.matches && step.apply(step.progress)===false){
                cancel();status('The values changed. Ask for a new walkthrough.');return;
              }
              if(fraction<1)raf=requestAnimationFrame(tick);
            };
            tick();
          };
          try{await say(step.line,start);}finally{cancelAnimationFrame(raf);}
          check(step);
          if(!started){
            status(step.line+' Playback paused. Say “resume walkthrough” to retry.');
            return;
          }
          if(step.apply?.(1)===false)throw Error('Values changed');
          sequence.index++;
          if(sequence.wait && sequence.index<sequence.steps.length){
            status(step.line+' Say “next” to continue.');return;
          }
        }
        cancel();
      }catch{
        if(!job.signal.aborted){cancel();status('The screen changed. Ask for a new walkthrough.');}
      }
    }
    function begin(steps,wait=false,restore){
      cancel();
      if(!steps.length){status('There is no visible content to walk through yet.');return;}
      tour={steps,index:0,wait,restore};
      void play();
    }
    function explain(names=views.displayed,wait=false){
      const clocks=new Set();
      begin(names.flatMap(name=>describe(name,clocks)),wait);
    }
    function route(cmd){
      if(tour){
        if(/^(?:pause|hold on|wait|pause (?:the )?walkthrough)$/.test(cmd)){pause();status('Walkthrough paused.');return true;}
        if(/^(?:stop|cancel|stop (?:the )?walkthrough|never mind)$/.test(cmd)){cancel();status('');return true;}
        if(/^(?:continue|go on|resume|keep going|next|next step|repeat (?:this|that) step)(?: (?:the )?walkthrough)?$/.test(cmd)){
          if(tour.wait && cmd.startsWith('repeat') && tour.index>0 && !tour.steps[tour.index-1].apply)tour.index--;
          if(!tour.wait && cmd==='next step' && tour.steps[tour.index]?.apply && !tour.steps[tour.index].progress){
            status('Resume or cancel the change first.');return true;
          }
          if(!tour.wait && cmd==='next step' && !tour.steps[tour.index]?.apply)tour.index++;
          void play();return true;
        }
        cancel();
      }
      if(!views.displayed.length)return false;
      cmd=cmd.replace(/^(?:(?:please|now|can you|could you|would you)[, ]+)+/,'');
      const wait=stopBetween.test(cmd);
      cmd=cmd.replace(stopBetween,'');
      const walkthrough=/^(?:walk (?:me|us) (?:through|thru)|take me through|talk me through|explain|step through|show me around) (.+?)(?: step by step| one (?:at a time|by one))?$/.exec(cmd);
      const target=walkthrough?.[1].replace(/^(?:the |my )/,'').replace(/^this (graph|chart|simulation|animation)$/,'$1');
      if(target){
        const names=views.displayed;
        if(/^(?:simulation|animation|graph|chart)$/.test(target)){
          const matches=names.filter(n=>views.frame(n)?.contentDocument?.querySelector('.scout-visual')?.scoutTimeline);
          if(matches.length && /^(simulation|animation)$/.test(target)){explain(matches,wait);return true;}
          const charts=names.filter(n=>views.chart(n));
          if(charts.length===1 && /^(graph|chart)$/.test(target)){explain(charts,wait);return true;}
        }
        if(/^(?:it|this|these|that|everything|what(?:'s| is) on (?:the )?screen|(?:all |these |these (?:two|three|four) |all (?:two|three|four) )?(?:open |visible |current )?(?:views|panes|screens|panels)|this (?:chart|graph|screen|canvas|dashboard|simulation))$/.test(target)){
          explain(names,wait);return true;
        }
        const index=/^(first|second|third|fourth) (?:view|pane|screen|panel)$/.exec(target);
        const chosen=index?[names[ordinal.indexOf(index[1])]].filter(Boolean):
          names.filter(name=>name===identify(target) || views.label(name).toLowerCase()===target.replace(/ (?:screen|view|panel|pane)$/,''));
        if(chosen.length===1){explain(chosen,wait);return true;}
      }
      const motion=target || cmd.replace(/^(?:slowly|gradually|animate|show me how to) /,'').replace(/ (?:slowly|gradually|while (?:you )?(?:explain|talk)|and (?:walk me through it|explain what changes))$/,'');
      if(!target && motion===cmd)return false;
      const calculators=views.displayed.flatMap(name=>{
        const frame=views.frame(name),host=frame.contentDocument?.querySelector('.scout-visual');
        return host?.scoutCalculator?[{...host.scoutCalculator,frame,host}]:[];
      });
      if(!calculators.length)return false;
      const range=/^(?:(?:how |what happens (?:if |when )?)?(?:changing|raising|lowering|moving|increasing|decreasing|changing the|change|raise|move|increase|lower|set|adjust) )(?:the )?(.+?) from ([$€£¥]?[\d.,]+%?) to ([$€£¥]?[\d.,]+%?)(?: (?:and|affects) (?:show|explain|how|what|profit|profitability|the impact)\b.*)?$/.exec(motion);
      // For a qualitative "how does X affect Y" question, demonstrate a
      // bounded example and restore it. Never guess a value for an edit.
      const illustration=target && /^how (changing|raising|increasing|lowering|decreasing) (?:the )?(.+?) (?:affects|impacts|changes) (?:the )?(.+)$/.exec(target);
      let command=range?'set '+range[1]+' to '+range[3]:motion.replace(/^(?:changing|raising|moving|increasing|decreasing) /,'set ');
      if(illustration){
        const key=illustration[2].replace(/^ticket prices?$/,'price');
        const choices=calculators.flatMap(c=>c.p.inputs.filter(f=>!f.options && f.label.toLowerCase()===key));
        const output=illustration[3].replace(/^profitability$/,'profit');
        if(!choices.length || !calculators.some(c=>c.p.outputs.some(o=>o.label.toLowerCase().includes(output))))return false;
        command=(/lowering|decreasing/.test(illustration[1])?'lower ':'raise ')+key+' by 10%';
      }
      const plan=views.transition(command,calculators);
      if(typeof plan==='string'){void say(plan);return true;}
      if(!plan)return false;
      const {edits,affected,readings}=plan;
      if(range && Number(range[2].replace(/[$€£¥,%]/g,''))!==edits[0].before){
        void say('The current '+edits[0].field.label+' is '+edits[0].before+'. Which starting value should I use?');return true;
      }
      if(illustration && edits.every(e=>e.value===e.before))return false;
      const steps=affected.flatMap(c=>describe(c.frame.dataset.scoutView));
      const main=affected.find(c=>c.fields.some(f=>usable(f.row))) || affected[0];
      const field=main.fields.find((f,i)=>edits.some(e=>main.model.links[i]===e.cell) && usable(f.row));
      const changes=edits.map(e=>e.field.label+' from '+(e.field.options?.[e.before]??e.before)+' to '+(e.field.options?.[e.value]??e.value));
      const node=field?.row || main.host;
      const verb=illustration?'For example, I’ll temporarily change ':'I’ll change ';
      steps.push({frame:main.frame,node,line:verb+changes.join(' and ')+'. Watch the connected values as they change.',apply:plan.apply});
      let offset=0;
      for(const c of affected){
        const results=readings.slice(offset,offset+c.p.outputs.length);
        offset+=results.length;
        if(results.length)steps.push({frame:c.frame,node:c.metrics,line:results.map(r=>r.label+' '+r.value).join('. ')+'.'});
      }
      if(illustration)steps.push({frame:main.frame,node,line:'Now I’ll restore the original value.',apply:f=>plan.apply(1-f)});
      begin(steps,wait,illustration?()=>plan.restore():null);return true;
    }
    return {route,explain,cancel,pause,get active(){return !!tour;}};
  }
  function create({views,point,status,canRead,signal,mailRead,openMail,presented}){
    let last,selection,failed,controller,revision=0,following,overdue=false;
    const focus=()=>views.active.includes(last)?last:views.displayed[0];
    const cancel=()=>{
      controller?.abort();
      controller=null;
    };
    // A full grid leaves new results accessible in chat. Keep the last
    // result in memory so choosing its view later doesn't repeat the search.
    const results=new Map();
    function reset(discard=false){
      if(discard)results.clear();
      cancel();revision++;last=selection=failed=following=null;overdue=false;
    }
    function interact(name,event){
      cancel();revision++;following=failed=selection=null;
      if(!views.visible(name))return;
      last=name;
      if(name==='Mail')return;
      const target=event?.target?.closest?.(rowSelectors[name] || '.space-file-name');
      if(target && visible(target))remember(name,target);
    }
    function remember(name,node){
      last=name;
      selection={name,node,doc:node.ownerDocument,title:textOf(node),url:node.ownerDocument.URL};
    }
    function current(){
      if(selection && views.visible(selection.name) && views.frame(selection.name)?.contentDocument===selection.doc &&
         selection.doc.URL===selection.url && (selection.open || visible(selection.node) && textOf(selection.node)===selection.title))
        return selection;
      // A drill-down may replace the entire list before the next utterance.
      // Re-read only the actual visible detail title, never the old list row.
      const name=focus();
      if(!name || !views.frame || !views.visible(name))return;
      const doc=views.frame(name)?.contentDocument;
      const title=doc?.querySelector('body.scout-pane main :is(.bot-heading,.task-detail-heading-title) h2');
      if(visible(title)){
        remember(name,title);
        return selection;
      }
    }
    // A title without an app name must match exactly one loaded row.
    // Recheck its identity after the pointer moves. Never infer a button by text.
    function byTitle(part){
      const m=/^(?:open|click(?: on)?) (?:the |my )?(.+?)(?: in here| in this view)?[.?!]*$/i.exec(part);
      if(!m || !views.frame || identify(m[1]) || /\b(?:email|mail|message|thread|send|delete|run|join|and|then|from|about|draft|reply|new|first|last|next|previous)\b/i.test(m[1]))return;
      const term=m[1].toLowerCase();
      const matches=[];
      for(const name of views.displayed){
        if(name==='Mail' || name==='Home')continue;
        const root=views.frame(name)?.contentDocument?.querySelector('body.scout-pane main');
        if(!root)continue;
        for(const node of rows(root,name)){
          const title=node.querySelector('.fc-list-event-title')?.innerText || node.title || node.innerText?.split('\n')[0];
          if(clean(title).toLowerCase()===term)matches.push({name,kind:'item',verb:'open',node});
        }
      }
      return matches.length===1?matches[0]:null;
    }
    function plan(input){
      const active=views.active;
      if(noScreens(input))return;
      const short=clean(input).replace(/[.!?]+$/,'');
      // Resolve quoted names before splitting multi-clause instructions.
      const explicit=short.replace(spokenPreface,'');
      const exact=catalogCommand(explicit);
      if(exact)return {views:active.includes('Plugins')?active:['Plugins'],actions:[exact]};
      // A file can live in a nested folder and be outside every visible
      // library page. Never guess which duplicate the user meant.
      const named=/^(?:open|show|pull up) (?:me )?(?:the |my )?(?:(?:workspace )?(file|folder|space) (?:called |named |titled )?(.+)|["“](.+)["”])$/i.exec(explicit);
      if(named && canRead?.() && typeof files!=='undefined'){
        const term=clean(named[2] || named[3]).replace(/^["“](.+)["”]$/,'$1');
        const kind=named[1]?.toLowerCase() || 'file';
        // Briq stores newly created Spaces as folders. Legacy Space
        // records can still be present in the same library.
        const matches=files.filter(f=>!f.trash && !f.assistantChat && isContainer(f)===(kind!=='file') &&
          f.type!=='Chat' && filePages[f.type] && clean(f.name).toLowerCase()===term.toLowerCase());
        if(matches.length>1)return {notice:'More than one '+kind+' has that name. Please choose the exact '+kind+'.'};
        if(matches.length===1){
          const file=matches[0],name=kind==='space'?'Space':kind==='folder'?'Files':filePages[file.type];
          return {views:active.includes(name)?active:[name],actions:[{name,kind:isContainer(file)?'container':'item',verb:'open',term,fileId:file.id}]};
        }
      }
      if(active.length){
        const alongside=/^(?:put|show|open|bring|move) (?:this|it|that)(?: one| pane| screen)? (?:alongside|beside|next to|with) (.+)$/i.exec(short);
        const also=/^(?:and|also|what about|how about) (.+?)(?: too| as well)?$/i.exec(short);
        const app=identify((alongside || also)?.[1] || '');
        if(app){
          const pages=unique([...active,app]);
          return pages.length>4?{notice:'Up to four views fit at once. Which view should I replace?'}:
            {views:pages,review:/^(?:what|how) about /i.test(short)};
        }
        if(dateFollowUp(short) && active.some(n=>n==='Calendar'||n==='Tasks'))return {views:active,review:true};
      }
      if(/^(?:retry|try (?:that )?again)[.!]?$/i.test(input.trim()) && failed)return failed;
      if(/^(?:stop|pause|cancel|let me take over|i['’]ll take over)(?: (?:moving|scrolling|navigating))?[.!]?$/i.test(input.trim()) && active.length)
        return {stop:true};
      const direction=/^(?:move|put|make|bring) (?:this|it|that|this one|that one|this pane|this view) (?:on |to )?(?:the )?(left|right|first|main|last|primary|front|second|third|fourth)(?: view| side| pane)?[.!]?$/i.exec(input.trim());
      if(direction && focus()){
        const key=focus(),order=active.filter(n=>n!==key),where=direction[1].toLowerCase();
        const index=['last','right'].includes(where)?order.length:Math.max(0,ordinal.indexOf(where));
        order.splice(index,0,key);
        return {views:order};
      }
      // Only run a sequence locally if every clause is a navigation operation.
      // An actual task must go to the ordinary agent as one complete request.
      if(/^(?:subject|body|type|write|say|append|message|recipient|reply|draft|edit|send|confirm|save|delete|archive)\b/i.test(input.trim()))return;
      const sequence=clean(input).replace(/^(open .+?) (?:and then|then|and) ((?:the )?(?:first|second|third|fourth|last) (?:email|task|event|bot|contact))([.?!]*)$/i,'$1 then open $2$3');
      const parts=sequence.split(/(?:[,.;]? (?:and )?then |(?:[.;] |,? and )(?=(?:open|click|select|highlight|search|scroll|find|switch to|point to|show|add|look up|pull up|read) ))/i);
      if(parts.length>8 || parts.some(x=>!x))return;
      if(parts.length>1 && /["“”]|\b(?:subject|body|saying|send|run|approve|reply|delete|draft|compose|remove|archive|save|write|mark|update|create|edit|book|schedule|confirm|tell|summari[sz]e)\b/i.test(input))return;
      let name=focus();
      const actions=[];
      for(const part of parts){
        let action=parse(part,name);
        if(!action && parts.length===1)action=byTitle(part);
        if(!action && parts.length>1){
          const m=/^(?:open|show|add|bring up|pull up|display) (?:me )?(.+?)(?: in (?:a )?split[- ]?(?:view|screen))?[.!?]*$/i.exec(part);
          if(m){
            const app=identify(m[1]);
            const layout=app?{views:[app]}:(views.parse?.(part) || scoutLiveViews.plan(part,active));
            if(layout?.views?.length && !layout.review){
              for(const page of layout.views){
                name=page;
                actions.push({name,kind:'view',relative:/^add |split[- ]?(?:view|screen)|alongside|beside|next to/i.test(part)});
              }
              continue;
            }
          }
          const intent=mailRead?.(part,name);
          if(intent)action={name:'Mail',kind:'mail',intent};
        }
        if(!action)return;
        if(action.kind==='search' && (/\b(?:his|her|their|the sender|this person|that company|him|them)\b/i.test(action.term) || action.term.length>240 || /\b(?:and then|and (?:send|email|make|call|write|add|message|book|open|update|review|read|check|show|list|compare|change|look up|see|find|search|run|start|join|execute|archive|reply|save|forward)|send|delete|approve|draft|create|schedule|summari[sz]e)\b/i.test(action.term)))return;
        name=action.name;
        actions.push(action);
      }
      if(actions.every(a=>a.kind==='view'))return;
      const targets=unique(actions.map(a=>a.name));
      const first=actions[0];
      const preserve=first.relative || (first.kind!=='view' && (targets.every(n=>active.includes(n)) || actions.some(a=>a.relative)));
      return {views:preserve?unique([...active,...targets]):targets,actions};
    }
    // Read the explicitly requested source first. Only the original user
    // turn goes to chat, once, after the source is verified in its own pane.
    function prepare(input){
      if(noScreens(input) || /["“”]|\b(?:send|delete|save|archive|approve|confirm|run|publish|forward|mark|remove|pay|buy|invite)\b/i.test(input))return;
      const m=/^((?:open|show|select|highlight|click on|find|read) .+?)[,.;]? (?:and then|then|and) ((?:tell me|explain|summari[sz]e|compare|check|review|look up|find out|see if|draft|prepare|write|turn|create|schedule|add|what|when|how)\b.+)$/i.exec(clean(input));
      if(!m)return;
      const source=m[1].replace(/^find (?:the )?((?:(?:latest|most recent) )?email (?:from|about) .+)$/i,'open $1');
      const intent=mailRead?.(source,focus());
      const action=intent?.kind==='item' && /^(open|read|show)$/.test(intent.op)?
        {name:'Mail',kind:'mail',intent:{...intent,op:'open'}}:parse(source,focus());
      if(!action || !['item','mail'].includes(action.kind))return;
      const targets=unique([action.name,...infer(m[2])]);
      const keep=targets.every(n=>views.active.includes(n));
      return {views:keep?views.active:targets,actions:[action],source:action.name,review:true};
    }
    function suggest(input,layout){
      if(usesVisibleControls(input) || noScreens(input) || /^what(?: is|['’]s) (?:a|an) \w+[?.!]*$/i.test(clean(input)))return;
      if(layout?.notice)return layout;
      // "Add a task" needs the agent. "Add Tasks" is a layout command.
      if(/^add (?:a |an |new )(?:new )?(?:task|event|contact|document|note|bot|agent|automation|trigger|folder|sheet|form|chart|drawing|database|snippet)\b/i.test(input.trim()))
        layout=null;
      if(layout && !layout.review)return layout;
      const targets=infer(input);
      if(!layout && !targets.length)return;
      if(!layout && targets.length===1 && targets[0]==='Mail' &&
         !/^(?:what|who|when|which|any|anything|summari[sz]e|catch me up|brief me|do i|how many)\b/i.test(input.trim()))return;
      if(!layout && targets.length===1 && !references.test(input) &&
         /^(?:open|find|search|look up|show|read) /i.test(input.trim()) &&
         !/\b(?:recent|latest|unread|newest|next|due|shared files|starred files|trash|activity|chats)\b/i.test(input) &&
         !/\b(?:deadlines?|overdue|past due|time slots?|free time|availability|slack|discord|dms|pipeline|customers|prospects|leads|to[- ]?dos?)\b/i.test(input))return;
      const request=requestText(input);
      const source=/\b(?:this|that|the selected|the current|the open) (\w+)/.exec(request)?.[1];
      const explicit=source && (kinds[source] || identify(source));
      const reference=explicit || (references.test(request)?current()?.name || focus():null);
      const pages=targets.length?targets:layout.views;
      // Keep the user's current comparison in place for ordinary edits.
      // An explicit request to switch views still takes precedence above.
      if((!reference || pages.some(page=>Object.values(filePages).includes(page))) &&
          /^(?:(?:hey )?scout[ ,]+|please |(?:can|could|would|will) (?:you|u) )*(?:create|make|build|add|update|schedule|book|reschedule|send|text|dm)\b/i.test(request)){
        const combined=unique(pages.length===1?[...views.active,...pages]:[...pages,...views.active]);
        if(combined.length>4)return {notice:'Up to four views fit at once. Which four should I use?'};
        return {views:combined,review:true};
      }
      // Keep an explicit source and any requested panes. If they are all
      // already displayed, a follow-up question should leave the grid intact.
      const keep=reference && views.active.includes(reference) && pages.every(name=>views.active.includes(name));
      const ordered=keep?views.active:unique([...(reference?[reference]:[]),...pages,...(layout?.views||[]).filter(
        name=>name!=='Meetings' || !pages.includes('Calendar') || pages.includes('Meetings'))]);
      return ordered.length>4?{notice:'Up to four views fit at once. Which four should I use?'}:{views:ordered,review:true};
    }
    async function ready(name,check,timeout=12000){
      if(!views.reveal(name))fail('Bring '+name+' into view first.');
      const frame=views.frame(name);
      const until=Date.now()+timeout;
      while(Date.now()<until){
        check();
        const doc=frame.contentDocument;
        if(!doc)fail('I can only use Briq pages in the call.');
        const root=doc.querySelector('body.scout-pane main');
        if(root && doc.readyState!=='loading' && visible(root) && frame.contentWindow.tabNavigationController){
          if(doc.querySelector('dialog[open]'))fail('Finish the open dialog in '+name+' first.');
          return {frame,root,doc};
        }
        await wait(60);
      }
      fail(name+' is still loading. Say “try again” once it opens.');
    }
    async function perform(action,check){
      const {name,kind}=action;
      const {frame,root,doc}=await ready(name,check,Object.values(filePages).includes(name)?60000:12000);
      const valid=()=>{
        check();
        if(!views.visible(name) || frame.contentDocument!==doc || !visible(root) || doc.querySelector('dialog[open]'))
          fail('The '+name+' page changed. Please repeat your request.');
      };
      const aim=async(node,click=false)=>{
        if(!visible(node))fail('That control is unavailable in '+name+'.');
        await point(node,valid,click,frame);
        valid();
      };
      last=name;
      if(kind==='view')return;
      if(name==='Plugins'){
        const win=frame.contentWindow;
        if(kind==='catalog'){
          const title=win.scoutOpenPlugin?.(action.term);
          if(!title || title.textContent!==action.term)fail('I couldn’t open that plugin in Briq.');
          selection={name,node:title,doc,title:action.term,url:doc.URL,open:true};
          await point(title,valid,false,frame,false);
          return 'Showing '+action.term+' in Plugins.';
        }
        if(kind==='search')win.scoutOpenPlugin?.();
      }
      if(kind==='container' || (kind==='item' && action.verb==='open' && action.term &&
          !['Chats','Files','Space'].includes(name) && Object.values(filePages).includes(name))){
        // The list may be covered by the last result. Only an exact,
        // unique file name can bypass a visible library selection.
        const matches=files.filter(file=>!file.trash && !file.assistantChat &&
          (kind==='container'?isContainer(file):filePages[file.type]===name) &&
          clean(file.name).toLowerCase()===clean(action.term).toLowerCase());
        if(action.fileId && (matches.length!==1 || matches[0].id!==action.fileId))
          fail('That file changed. Choose it again.');
        if(matches.length>1)fail('More than one file has that name. Choose it in '+name+'.');
        if(matches.length===1){
          const file=matches[0];
          const node=kind==='container'?
            await frame.contentWindow.scoutOpenContainer(file.id,file.name,()=>{valid();return true;}):
            await frame.contentWindow.scoutShowOutput({fileId:file.id,type:file.type},()=>{valid();return true;});
          valid();
          if(!node || (kind!=='container' && frame.contentWindow.scoutFileContext()?.id!==file.id))
            fail('I couldn’t open that file here. Check '+name+' for an unfinished edit.');
          selection={name,node,doc,title:file.name,url:doc.URL,open:true};
          await point(node,valid,false,frame,false);
          return 'Opened '+file.name+'.';
        }
      }
      if(kind==='scroll'){
        const inside=rows(root,name)[0];
        const scrollable=el=>el.scrollHeight>el.clientHeight+1 && /auto|scroll/.test(doc.defaultView.getComputedStyle(el).overflowY);
        let area=inside;
        while(area && !scrollable(area))area=area.parentElement;
        area=area || [root,...root.querySelectorAll('*')].filter(el=>visible(el)&&scrollable(el))
          .sort((a,b)=>b.clientHeight*b.clientWidth-a.clientHeight*a.clientWidth)[0] || doc.scrollingElement;
        if(!area || area.scrollHeight<=area.clientHeight+1)fail('Everything fits in '+name+'.');
        const d=action.direction,old=area.scrollTop;
        const top=d.endsWith('top')?0:d.endsWith('bottom')?area.scrollHeight:old+area.clientHeight*(d==='up'?-.78:.78);
        await point(area,valid,false,frame,false);
        valid();
        area.scrollTo({top,behavior:'instant'});
        if(old===area.scrollTop)return 'Already at the edge of '+name+'.';
        return '';
      }
      if(kind==='filter'){
        const control=root.querySelector(({CRM:'select[aria-label="CRM collection"]',Tasks:'select[aria-label="Show tasks"]',
          Calendar:'select[aria-label="Calendar view"]'})[name]);
        const option=Array.from(control?.options||[]).find(o=>!o.disabled && o.text.trim().toLowerCase()===action.value);
        if(!option)fail('That view is unavailable in '+name+'.');
        await aim(control.closest('.pane-location') || control,true);
        control.value=option.value;
        control.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
        await wait(125);check();
        const selected=root.querySelector('select[aria-label="'+control.ariaLabel+'"]')?.selectedOptions[0];
        if(selected?.text!==option.text)fail('I couldn’t verify that view in '+name+'.');
        selection=null;
        return name+' · '+option.text;
      }
      if(kind==='date'){
        const bar=root.querySelector('.calendar-controls');
        await aim(bar,true);
        const date=doc.defaultView.scoutCalendarDate?.(action.value);
        if(!date)fail('I couldn’t verify that date. Try YYYY-MM-DD.');
        selection=null;
        return 'Calendar · '+date;
      }
      if(kind==='search'){
        const buttons=[...root.querySelectorAll('button[aria-controls^="file-library-search-"],button.automation-icon,button.plugin-search-toggle')].filter(el=>visible(el) &&
          /^(?:search (?:this )?|find an event)/i.test(el.ariaLabel) && !el.closest('dialog,[popover]'));
        const inputEl=()=>[...root.querySelectorAll('.page-search-row input[type=search],input.automation-search,input.plugin-search,#plugin-search')].find(el=>visible(el) &&
          !el.closest('dialog,[popover],#editor,.scout-home-page') && /search|find/i.test(el.placeholder || el.ariaLabel));
        let field=inputEl();
        if(!field && buttons.length===1){
          await aim(buttons[0],true);
          buttons[0].click();
          await wait(90);valid();
          field=inputEl();
        }
        selection=null;
        if(field){
          await aim(field);
          const value=action.term;
          // Commit a single filter change. A manual takeover while the
          // pointer is moving must never leave a partial search in the app.
          if(!reducedMotion())await wait(180);
          valid();
          if(!visible(field)||field.disabled||field.readOnly)fail('Search is no longer available.');
          field.value=value;
          field.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
          await wait(220);valid();
          if(!visible(field) || field.value!==value)fail('The search changed. Please try again.');
          const first=rows(root,name)[0];
          if(value && first){
            const title=textOf(first);
            await aim(first);
            if(rows(root,name)[0]!==first || textOf(first)!==title)fail('The search results changed. Choose a result again.');
            remember(name,first);
          }
          return value?'Search applied in '+name+'.':'Cleared search in '+name+'.';
        }
        if(!action.term)fail('There’s no open search in '+name+'.');
        const match=rows(root,name).find(item=>textOf(item).toLowerCase().includes(action.term.toLowerCase()));
        if(!match)fail('I couldn’t find that in the visible '+name+' list.');
        await aim(match);remember(name,match);
        return 'Found '+textOf(match)+' in '+name+'.';
      }
      let list=rows(root,name);
      // A newly mounted page may render its toolbar before the list arrives.
      const until=Date.now()+2000;
      while(!list.length && kind==='item' && !action.node && Date.now()<until){
        await wait(70);valid();
        list=rows(root,name);
      }
      if(!list.length)fail('There are no available rows in '+name+'.');
      if(kind==='read'){
        const items=list.filter(el=>{const r=el.getBoundingClientRect();return r.top<frame.clientHeight && r.bottom>0;}).slice(0,5);
        if(!items.length)fail('There are no visible rows in '+name+'.');
        await aim(items[0]);remember(name,items[0]);
        return items.map(textOf).join('. ');
      }
      const {term,index,verb}=action;
      const prior=current();
      let at=number(index);
      if(action.node)at=list.indexOf(action.node);
      else if(term){
        const key=text=>clean(text).toLowerCase().replace(/(\d) (am|pm)\b/g,'$1$2');
        const target=key(term);
        const matches=list.filter(el=>{
          const text=key(textOf(el));
          if(name==='Calendar' && /^\d{1,2}:\d{2}(?:[ap]m)?$/.test(target))
            return text.split(' ')[0].replace(/(am|pm)$/,'')===target || text.split(' ')[0]===target;
          return text.includes(target);
        });
        if(matches.length>1)fail('Several results match in '+name+'. Which number?');
        at=list.indexOf(matches[0]);
      }else if(at===-1)at=list.length-1;
      else if(at===null){
        if(prior?.name!==name || !list.includes(prior.node))fail('Select a result in '+name+' first.');
        at=list.indexOf(prior.node)+(index==='next'?1:index==='previous'?-1:0);
      }
      const node=list[at];
      if(!node)fail('I can’t find that result in '+name+'.');
      const label=textOf(node);
      const open=verb==='open';
      await aim(node,open);
      if(textOf(node)!==label || rows(root,name)[at]!==node)fail('The list changed. Choose the item again.');
      remember(name,node);
      if(open){
        // Only the native record opener may be dispatched. Never click another
        // button (Run, Join, Delete, Send...) based on its text or position.
        const item=node.matches('.fc-list-event')?node.querySelector('.fc-list-event-title a'):node;
        if(!item || name==='Home' || item.closest('form') || item.matches('a[href],:disabled') ||
          item.closest('a[href]') || !item.matches('button.crm-entry,button.preview-task-row,button.agents-open,button.message-section-row,button.tool-open,button.space-file-name,button.plugin-entry,button.meeting-entry-title,.fc-event,.fc-list-event-title a'))
          fail('I highlighted it. Open this item manually to continue.');
        const before=doc.URL;
        const details='dialog[open],.crm-detail,.task-detail-layout,.conversation-open';
        const priorDetail=doc.querySelector(details);
        item.click();
        // Remember synchronous navigation immediately. An interruption as
        // soon as the new title appears must still refer to the opened item.
        const deadline=Date.now()+1800;
        do{
          check();
          if(frame.contentDocument!==doc || !views.visible(name))fail('The page changed. Choose the item again.');
          const detail=doc.querySelector(details);
          if(doc.URL!==before || (detail && detail!==priorDetail) || node.getAttribute('aria-current')==='true'){
            selection={name,node,doc,title:label,url:doc.URL,open:true};
            return 'Opened in '+name+'.';
          }
          await wait(40);
        }while(Date.now()<deadline);
        fail('I selected '+label+' but couldn’t verify it opened.');
      }
      return label;
    }
    function reducedMotion(){return window.matchMedia('(prefers-reduced-motion: reduce)').matches;}

    function execute(plan,say,continueTurn){
      cancel();
      const job=controller=new AbortController();
      const check=()=>{
        if(job.signal.aborted || signal.aborted || !canRead())throw new DOMException('Interrupted','AbortError');
      };
      failed=null;
      (async()=>{
        let line;
        for(const action of plan.actions){
          check();
          if(action.kind==='mail'){
            if(!views.reveal('Mail'))fail('Bring Mail into view first.');
            last='Mail';selection=null;
            line=await openMail(action.intent,check,job.signal);
          }else line=await perform(action,check);
          if(line && action!==plan.actions.at(-1)){
            check();await say(line);check();
          }
        }
        check();
        if(plan.source){
          const picked=plan.source==='Mail'?null:current();
          if(plan.source!=='Mail' && picked?.name!==plan.source)fail('The selection changed. Please choose the item again.');
          continueTurn(()=>!job.signal.aborted && (!picked || current()===picked));
        }else if(line)await say(line);
        else status('');
      })().catch(error=>{
        if(job.signal.aborted || signal.aborted || error.name==='AbortError')return;
        // Retrying is limited to a single non-mutating navigation step.
        const action=plan.actions.at(-1);
        if(plan.actions.length===1 && action.verb!=='open' && action.kind!=='mail')failed=plan;
        status(error.userNotice || 'The page changed. Please choose the item again.');
      }).finally(()=>{if(controller===job)controller=null;});
    }
    async function restore(name){
      const data=results.get(name),stamp=revision;
      if(!data || !views.visible(name))return;
      const valid=()=>stamp===revision && canRead() && !signal.aborted && views.visible(name);
      const check=()=>{if(!valid())throw Error('View changed');};
      try{
        const {frame,doc}=await ready(name,check);
        if(!valid() || doc.querySelector('.scout-output') || frame.contentWindow.scoutEditorHere?.())return;
        const shown=await frame.contentWindow.scoutShowOutput?.(data,valid);
        if(shown && !frame.scoutTemplate && results.get(name)===data)results.delete(name);
      }catch{} // Leave the native page intact on cancellation.
    }
    function follow(input,source){
      // A new user turn, manual input or a closed call invalidates this bridge.
      // Page context is resolved again for each turn and workspace scope.
      failed=null;
      const stamp=++revision;
      const valid=()=>revision===stamp && !signal.aborted && canRead();
      const request=requestText(input);
      const visualRequest=!source && scoutVisuals.requested(input,views.active.some(v=>scoutVisuals.slots.includes(v)));
      const selected=(source || references.test(request))?current():null;
      // Retain only the topic across a date follow-up. Recount on each turn.
      overdue=views.active.includes('Tasks') && (dateFollowUp(input)?overdue:/\b(?:overdue|past due)\b/.test(request));
      const filePanes=()=>valid()?views.displayed.flatMap(name=>{
        const owner=views.frame(name)?.contentWindow;
        const file=owner?.scoutFileContext?.();
        return file?[{name,owner,...file}]:[];
      }):[];
      function editor(id){
        const open=filePanes().find(f=>f.id===id)?.owner.scoutEditorHere?.();
        if(open?.routeFile?.id===id)return open;
      }
      const context=()=>{
        const apps=views.displayed;
        if(!valid() || !apps.length)return;
        const item=selected && current()===selected?{pane:selected.name,title:selected.title}:undefined;
        const shown=filePanes();
        const sheet=/\b(?:spreadsheet|workbook|worksheet|sheet|cell [a-z]{1,3}\d+|(?:set|change|update) [a-z]{1,3}\d+)\b/i.test(request);
        const file=(sheet && shown.find(f=>f.name==='Sheets')) || shown.find(f=>f.name===focus()) ||
          (shown.length===1 && /\b(?:it|this|that|these|the data|chart|graph|plot|rows?|columns?)\b/.test(request)?shown[0]:null);
        return {pageLabel:'Scout call · '+apps.join(', '),liveOverdue:overdue,fileId:file?.id,worksheet:file?.worksheet,selectedCell:file?.cell,
          text:JSON.stringify({visiblePanes:apps,focusedPane:focus(),selectedItem:item,visibleVisuals:views.visualContext?.(),
            openFiles:shown.length?shown.map(({name,id,worksheet,cell})=>({pane:name,id,worksheet,cell})):undefined})};
      };
      function targets(){
        if(!valid())return [];
        return views.displayed.flatMap(name=>{
          const frame=views.frame(name),doc=frame?.contentDocument;
          if(!doc || !visible(frame) || !doc.body?.classList.contains('scout-pane') ||
             doc.querySelector('dialog[open]') || name==='Home')return [];
          const owner=frame.contentWindow;
          // Editors and email delivery use their dedicated typed tools.
          if(owner.scoutEditorHere?.() || doc.querySelector('.scout-output'))return [];
          const root=doc.querySelector('#workspace-content');
          if(!visible(root))return [];
          return [{name,root,owner,url:doc.URL,frame}];
        });
      }
      async function indicate(target,node,click){
        const check=()=>{
          if(!valid() || !targets().some(t=>t.frame===target.frame && t.root===target.root && t.url===target.url) || !visible(node))
            throw Error('The call view changed. Select the control again.');
        };
        check();
        await point(node,check,click,target.frame);
        check();
        last=target.name;
      }
      // Follow verified native tool results. Data can only select predefined
      // routes and highlight existing rows. It can never trigger a click.
      const pending=new Map();
      const requestedDay=views.active.includes('Calendar') && calendarQuestionDay(input);
      if(requestedDay)pending.set('Calendar',{day:requestedDay});
      let painting=false;
      async function flush(){
        if(painting || !valid())return;
        painting=true;
        try{
          while(pending.size && valid()){
            const [name,data]=pending.entries().next().value;
            if(!views.active.includes(name)){
              if(views.active.length>=4 || views.apply({views:[...views.active,name]})){pending.delete(name);continue;}
            }
            const check=()=>{if(!valid())throw new Error('View changed');};
            // A committed result can arrive before the native editor finishes
            // booting. Wait for the view only. Never replay the write.
            const pane=await ready(name,check,90000).catch(()=>null);
            check();
            if(pending.get(name)!==data)continue;
            pending.delete(name);
            if(!pane)continue;
            const {root,doc,frame}=pane;
            if(data.catalog && name==='Plugins'){
              const node=frame.contentWindow.scoutOpenPlugin?.(data.catalog);
              if(node && visible(node)){last=name;presented?.();}
              continue;
            }
            if(data.fileId || data.inline || data.preview){
              // A newly mounted native pane can have a toolbar before its file
              // bridge or account manifest is ready. Keep the exact saved id
              // and retry only the read/display step, never the creation.
              const current=()=>valid() && frame.contentDocument===doc && views.visible(name) && !pending.has(name);
              const owner=frame.contentWindow;
              if(data.fileId){
                await owner.workspaceShellReady;
                for(let attempt=0;current() && !owner.scoutShowOutput && attempt<60;attempt++)await wait(50);
              }
              if(!current())continue;
              let anchor=await owner.scoutShowOutput?.(data,current);
              if(data.type==='Note' && data.fileId && !anchor){
                for(let attempt=0;attempt<20 && current() && !anchor;attempt++){
                  if(owner.scoutEditorHere?.() || doc.querySelector('dialog[open]'))break;
                  await wait(75);
                  if(current())anchor=await owner.scoutShowOutput?.(data,current);
                }
              }
              check();
              if(anchor && visible(anchor) && views.visible(name) && frame.contentDocument===doc){
                last=name;
                selection=null;
                presented?.();
                await point(anchor,check,false,frame,false);
              }
              continue;
            }
            let day;
            if(name==='Calendar'){
              const targetDay=/^\d{4}-\d\d-\d\d$/.test(data.day)?data.day:requestedDay;
              // An iframe can be ready before FullCalendar mounts. Retry only
              // absolute dates while this same turn and pane are still current.
              for(let i=0;targetDay && i<25;i++){
                if(!views.visible(name) || frame.contentDocument!==doc || doc.querySelector('dialog[open]') || pending.has(name))break;
                day=doc.defaultView.scoutCalendarDate?.(targetDay);
                if(day)break;
                await wait(80);check();
              }
              if(pending.has(name) || frame.contentDocument!==doc)continue;
            }
            if(data.section && name==='CRM'){
              const menu=root.querySelector('select[aria-label="CRM collection"]');
              if(menu && Array.from(menu.options).some(o=>o.value===data.section) && menu.value!==data.section){
                menu.value=data.section;
                menu.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
              }
            }
            await wait(125);check();
            const title=clean(data.title).toLowerCase();
            const matches=el=>data.taskId?el.closest('[data-task-id]')?.dataset.taskId===data.taskId:
              data.roomId?el.dataset.conversationId===data.roomId:
              title && textOf(el).toLowerCase().includes(title);
            const findItem=()=>{
              if(data.roomId && data.messageId){
                const sent=root.querySelector('[data-room="'+CSS.escape(data.roomId)+'"] [data-source-message="'+CSS.escape(data.messageId)+'"]');
                if(visible(sent))return sent;
              }
              return rows(root,name).find(matches);
            };
            let item=findItem();
            if(!item && data.taskId && name==='Tasks' && !doc.querySelector('dialog[open],.task-detail-layout')){
              const search=root.querySelector('input[placeholder="Search tasks"]');
              if(search?.value && !clean(data.title).toLowerCase().includes(search.value.trim().toLowerCase())){
                search.value='';
                search.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
                item=findItem();
              }
              // A newly saved task can be hidden by a previous section filter.
              // Switch the list, without changing the chosen account.
              const picker=root.querySelector('.pane-location select[aria-label="Show tasks"]');
              if(!item && visible(picker) && !['All','Stream'].includes(picker.value)){
                picker.value='All';
                picker.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
                await wait(100);check();
                item=rows(root,name).find(matches);
              }
            }
            // A confirmed write may beat the matching storage event or GET.
            // Wait only for its rendered row. Never repeat the underlying write.
            if(data.taskId || data.roomId || (name==='Calendar' && data.day && title)){
              for(let n=0;!item && n<20;n++){
                await wait(75);check();
                if(pending.has(name) || frame.contentDocument!==doc || doc.querySelector('dialog[open]'))break;
                item=findItem();
              }
              if(pending.has(name) || frame.contentDocument!==doc || doc.querySelector('dialog[open]'))continue;
            }
            const dateRow=day && root.querySelector('.fc-list-day[data-date="'+day+'"]');
            const node=item || dateRow || root.querySelector('.pane-name,.agents-bar,.tool-header,h1,h2') || rows(root,name)[0];
            if(visible(node) && views.visible(name)){
              await point(node,check,false,frame);
              last=name;
              if(item)remember(name,item);
            }
          }
        }catch{
          // Display failures must not retry or change the underlying action.
          if(valid())pending.clear();
        }finally{painting=false;}
      }
      const revisions=new Map();
      let preview;
      function previewSource(id,tab){preview={id,tab};}
      const handlesFile=file=>!!filePages[file.type] && !['Chat','Folder','Space'].includes(file.type);
      // A multi-step plan can return a workbook followed by a chart with
      // the same dataset. Use Briq's normal worksheet link only for an
      // exact, unambiguous match within the files created by this request.
      async function linkChart(plan){
        if(!valid() || /\b(?:snapshot|independent|separate data|unlinked|static)\b/i.test(input))return;
        const made=plan.files.filter(f=>!f.trash && plan.createdIds.has(f.id));
        const books=made.filter(f=>f.type==='Sheet');
        const charts=made.filter(f=>f.type==='Chart' && !scoutStoredFile(f.id) && f.content?.rows?.length);
        if(books.length!==1 || !charts.length)return;
        const sheet=books[0];
        try{
          const book=await chartWorkbook(sheet,undefined,scoutCallCalculate);
          if(book.names.length!==1 || !valid())return;
          const tab=book.names[0],data=chartDataset(book.read(tab));
          for(const {content} of charts){
            const source=content.prepBase || content;
            if(sameScoutValue(data.columns,source.columns) && sameScoutValue(data.rows,source.rows))
              content.source={sheetId:sheet.id,name:sheet.name,tab,stamp:sheet.officeBlob || String(sheet.updated)};
          }
        }catch{} // An incompatible dataset stays a standalone chart.
      }
      function saved(file,edit){
        if(!valid() || !file?.id || !handlesFile(file))return;
        const name=filePages[file.type];
        const version=file.officeBlob || file.updated;
        if(revisions.get(file.id)===version && revisions.has(file.id) && !edit)return;
        revisions.set(file.id,version);
        if(edit && name==='Sheets')window.scoutDataChanged?.({app:'Sheets'});
        pending.set(name,{fileId:file.id,type:file.type,edit});
        void flush();
      }
      function step(action,result){
        if(!valid() || !result || result.error)return;
        if(action==='preview' || action==='catalog'){
          const page=action==='preview' && result.workspace?'Files':'Plugins';
          pending.set(page,action==='catalog'?{catalog:result.name}:{preview:result});
          void flush();
          return;
        }
        if(action==='import_cloud_file' && result.file?.id){
          const file=scoutStoredFile(result.file.id);
          if(file && file.type===result.file.type)saved(file);
        }
        const target=result?.appTarget || result?.notificationTarget;
        const source=action?.source || result?.source;
        const name=sources[source] || (target?.type==='Plugin'?'Plugins':target?.type) ||
          ({'Completed agent creation':'Bots','Completed CRM stage change':'CRM'})[action];
        const add=(page,data)=>{
          if(page!=='Mail' && scoutLiveViews.names.includes(page) && !pending.get(page)?.fileId)pending.set(page,data);
        };
        if(name)add(name,{section:target?.section || ({deals:'deal',people:'person',companies:'company',calls:'call'})[source],
          roomId:target?.roomId,messageId:target?.messageId,day:target?.day,
          title:result?.items?.[0]?.name || result?.items?.[0]?.title || target?.label ||
            (name==='Calendar' && result?.calendarReceipts?.at(-1)?.title)});
        if(action==='reply'){
          for(const link of result.changes || []){
            if(link.action!=='Removed' && handlesFile(link)){
              const file=scoutStoredFile(link.id);
              if(file)saved(file);
            }
          }
          // Display-only answers use the existing safe chat renderer. No
          // workspace file is created from a preview or from reply text.
          if(result.presentation?.panels && valid()){
            const append=/^(?:(?:please|hey scout|now|also|and|then)[, ]+|(?:can|could|would) (?:you|u) )*add (?:a |an |another |one more |the )?(?:[\w-]+ ){0,4}(?:screen|view|pane|panel|planner|board|dashboard|chart|graph|calculator|tool|lab|map|app|prototype|table|simulator|simulation|preview|editor|explorer)\b/.test(request) ||
              /\b(?:alongside|next to|beside) (?:it|this|these|that|those|the other (?:views|screens))\b/.test(request);
            const issue=views.present(result,(anchor,frame)=>{
              if(!valid())return;
              presented?.();
              if(anchor.hasAttribute('data-focus')){
                const check=()=>{if(!valid() || frame.hidden)throw Error('View changed');};
                void point(anchor,check,false,frame,false).catch(()=>{});
              }
            },undefined,append);
            if(!issue && asksForGuide.test(input)){
              result.guidedViews=views.active.filter(v=>scoutVisuals.slots.includes(v));
              result.guidedPause=stopBetween.test(input);
            }
            if(issue)status(issue);
            return;
          }
          const inline=scoutInline.callResult(input,result);
          if(inline){
            const {page}=inline;
            // Keep existing files and pending tool results in place. An
            // unrelated output must never dismiss the source it came from.
            const free=name=>!pending.has(name) && !views.frame(name)?.contentWindow?.scoutFileContext?.();
            const target=free(page)?page:['Docs','Sheets','Charts'].find(name=>!views.active.includes(name) && free(name));
            if(target){
              const data={inline:{...inline,preview,title:target===inline.title?undefined:inline.title}};
              if(['Web','Watchlist','Dashboard'].includes(target) || !views.active.includes(target) && views.active.length===4)
                results.set(target,data);
              else results.delete(target);
              pending.set(target,data);
            }
          }
        }
        for(const item of Array.isArray(result.outputs)?result.outputs:[]){
          if(item?.id && handlesFile(item)){
            const file=scoutStoredFile(item.id);
            if(file && file.type===item.type)saved(file);
            continue;
          }
          if(item?.type==='Folder' && views.active.includes('Tasks'))continue;
          add(filePages[item?.type] || (item?.when?'Calendar':null),{title:item?.name || item?.title,day:typeof item?.when==='string'?item.when.slice(0,10):null});
        }
        if(pending.size)void flush();
      }
      function committed(plan){
        if(stamp!==revision || signal.aborted)return;
        const outputs=[...plan.records,...plan.calendar.values()].filter(r=>r?.type==='event'||r?.type==='meeting');
        for(const link of plan.links){
          if(link.record)continue;
          const file=plan.files.find(f=>f.id===link.id);
          if(link.taskId || link.showTasks){
            const task=file?.tasks?.find(t=>link.taskId?t.id===link.taskId:plan.createdIds.has(t.id));
            pending.set('Tasks',{title:task?.title,taskId:task?.id});
          }else if(file && handlesFile(file))saved(file);
          else if(file)outputs.push({type:file.type,name:file.name});
        }
        step('commit',{outputs});
      }
      // A visual follow-up can never change the outcome of an agent save.
      const visual=fn=>(...args)=>{
        try{fn(...args);}catch{pending.clear();}
      };
      if(pending.size)void flush();
      following={visual:visualRequest,guided:asksForGuide.test(input),current:valid,layout:()=>valid()?views.active.filter(v=>!scoutVisuals.slots.includes(v)):[],get panes(){return !!views.active.length;},context,editor,targets,indicate,handlesFile,linkChart,previewSource,saved:visual(saved),
        step:visual(step),committed:visual(committed),flush};
      return following;
    }
    return {plan,prepare,suggest,execute,interact,cancel,reset,restore,follow,focus,
      changed(name){revision++;following=null;failed=null;if(name)last=name;},
      resume(){void following?.flush();}};
  }
  return {walkthrough,normalize,mailSequence,parse,infer,noScreens,requestText,usesVisibleControls,create};
})();

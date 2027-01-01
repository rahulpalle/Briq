// Calls and meeting previews use route keys, never model-provided URLs,
// HTML, message text or commands to run inside another workspace.
const scoutLiveViews=(()=>{
  // Static same-origin document for generated visuals. No prompt, provider
  // text or file data enters srcdoc. The parent supplies the validated UI.
  const visualDocument='<!doctype html><html lang="en"><head><meta charset="utf-8">'+
    '<script src="/theme.js" data-workspace></script>'+
    ['theme','style','scout-math','preview-shell','scout-live-views'].map(name=>'<link rel="stylesheet" href="/'+name+'.css">').join('')+
    '</head><body class="workspace-shell scout-pane scout-result-pane pane-library scout-visual-document">'+
    '<header class="pane-head pane-fallback"><div class="pane-name"></div></header></body></html>';
  // Reuse the actual panel renderer for a saved answer. Opening an old
  // canvas must not replace a live draft or start another voice session.
  function review(message,panels){
    const event=new CustomEvent('scout:reveal-canvas',{cancelable:true,detail:message.id});
    if(!window.dispatchEvent(event))return;
    const dialog=element('dialog','','scout-canvas-review');
    dialog.ariaLabel='Saved canvas';
    const header=element('header'),close=element('button');
    close.ariaLabel='Close canvas';close.append(outlineIcon('close'));close.onclick=()=>dialog.close();
    header.append(element('strong','Canvas'),element('span','Saved with this reply'),close);
    const grid=element('div','','canvas-review-grid');
    grid.dataset.views=panels.length;
    const clock=panels[0].fall && scoutVisuals.clock(panels[0].fall);
    const channels=scoutVisuals.link(panels),sessions=scoutCanvas.sessions(panels);
    const frames=panels.map((p,i)=>{
      const f=element('iframe');
      f.title=p.name;f.srcdoc=visualDocument;
      f.scoutDismiss=()=>dialog.close();
      f.addEventListener('load',async()=>{
        const win=f.contentWindow,doc=f.contentDocument;
        if(!dialog.open || !doc?.querySelector('.pane-head'))return;
        win.synchronousTheme?.follow(window.synchronousTheme.preference,true);
        installCallFiles('chat',doc.querySelector('.pane-head'),win);
        win.scoutToggleFile=()=>expand(grid.hasAttribute('data-focus')?null:f);
        doc.addEventListener('keydown',escape);
        try{
          await win.scoutShowOutput({id:message.id,visual:p,clock,channel:channels[i],sources:message.webCitations,
            session:{...sessions[i],sources:message.webCitations}},()=>dialog.open);
          f.title=p.name+' in saved canvas';
          if(panels.length===1)doc.querySelector('.scout-pane-expand')?.remove();
        }catch{
          doc.body.replaceChildren(element('p','This view could not be restored.'));
        }
      });
      return f;
    });
    function expand(active){
      grid.toggleAttribute('data-focus',!!active);
      for(const frame of frames){
        frame.hidden=!!active && frame!==active;
        frame.toggleAttribute('data-file-expanded',frame===active);
        frame.contentWindow?.scoutFileExpanded?.(frame===active);
      }
    }
    function escape(e){
      if(e.key!=='Escape'||e.defaultPrevented)return;
      e.preventDefault();
      if(grid.hasAttribute('data-focus'))expand(null);
      else dialog.close();
    }
    dialog.addEventListener('keydown',escape);
    dialog.addEventListener('close',()=>{
      clock?.stop();
      for(const f of frames)f.contentWindow?.scoutClearVisual?.();
      dialog.remove();
    },{once:true});
    dialog.append(header,grid);document.body.append(dialog);dialog.showModal();
    grid.append(...frames);
  }
  const pages={
    Mail:{view:'Email'},CRM:{view:'CRM',crmKind:'person'},Calendar:{view:'Calendar',calendar:'listWeek'},
    Tasks:{view:'Tasks'},Meetings:{view:'Meetings'},Calls:{view:'CRM',crmKind:'call'},Notes:{view:'Notes'},Messages:{view:'Messages'},
    Docs:{view:'Docs'},Sheets:{view:'Sheets'},Slides:{view:'Slides'},Files:{view:'Folders'},
    Bots:{view:'Agents'},Skills:{view:'Agents',toolSection:'skills'},
    Automations:{view:'Agents',toolSection:'automations'},Triggers:{view:'Agents',toolSection:'triggers'},
    Code:{view:'Code'},Simulations:{view:'Simulations'},Organizations:{view:'Organizations'},Plugins:{view:'Plugins'},
    Forms:{view:'Forms'},Drawings:{view:'Drawings'},Charts:{view:'Charts'},Databases:{view:'Databases'},Activity:{view:'Activity'},
    Snippets:{view:'Snippets'},PDFs:{view:'PDFs'},Space:{view:'Recent'},Shared:{view:'Shared'},
    Starred:{view:'Starred'},Chats:{view:'Chats'},Home:{splitSearch:''},Trash:{view:'Trash'}
  };
  // Extra destinations are explicit picker / layout choices. Never infer a
  // page switch from a word like "review" in a normal conversation.
  const templates={Web:'Search the web for ',Dashboard:'Build a dashboard for ',Watchlist:'Show a stock list with current prices for '};
  const widgets=['Review','Deadlines','Checklist','Usage'];
  const extras={
    Drafts:{view:'Drafts'},Scheduled:{view:'Scheduled'},
    Companies:{view:'CRM',crmKind:'company'},Deals:{view:'CRM',crmKind:'deal'},
    Reports:{view:'CRM',crmKind:'reports'},Lists:{view:'CRM',crmKind:'list'},Directory:{view:'CRM',crmKind:'directory'},
    ...Object.fromEntries(widgets.map(name=>[name,{splitSearch:''}])),
    Web:{view:'Docs'},Dashboard:{view:'Charts'},Watchlist:{view:'Sheets'}
  };
  const names=Object.keys(pages),choices=[...names,...Object.keys(extras)],limit=4;
  const grid=['Mail','Calendar','Bots','Tasks'];
  const aliases={dashboard:'Home',dashboards:'Home',inbox:'Mail',email:'Mail',emails:'Mail',mailbox:'Mail',agenda:'Calendar',schedule:'Calendar',
    contacts:'CRM',people:'CRM',task:'Tasks','to do list':'Tasks','to-do list':'Tasks',documents:'Docs',
    spreadsheets:'Sheets',presentations:'Slides',folders:'Files',meeting:'Meetings',note:'Notes',
    calender:'Calendar',cal:'Calendar',calendars:'Calendar',bot:'Bots',agent:'Bots',agents:'Bots','ai bots':'Bots',
    'ai agents':'Bots',skill:'Skills',automation:'Automations',trigger:'Triggers',simulation:'Simulations',
    plugin:'Plugins',organization:'Organizations',organisations:'Organizations',
    'task list':'Tasks','to dos':'Tasks','to-dos':'Tasks',doc:'Docs',document:'Docs',sheet:'Sheets',
    spreadsheet:'Sheets',presentation:'Slides',file:'Files',folder:'Files',form:'Forms',drawing:'Drawings',
    database:'Databases',chart:'Charts',slide:'Slides',snippet:'Snippets',pdf:'PDFs',recents:'Space','shared files':'Shared',
    'starred files':'Starred','chat history':'Chats','chat list':'Chats','recent chats':'Chats',
    hub:'Home','home hub':'Home','home dashboard':'Home','c r m':'CRM'};
  const destinations=new Map([...choices.map(name=>[name.toLowerCase(),name]),...Object.entries(aliases),
    ['workflows','Automations'],['web results','Web'],['stock list','Watchlist'],['result dashboard','Dashboard']]);
  // Only match the names of known sections in questions. Singular nouns
  // like "file", "form" and "agent" are too ambiguous outside navigation.
  const questionPages=names.filter(name=>!['Home','Trash','Shared','Starred','Code','Space','Activity'].includes(name));
  const sections=new RegExp('\\b(?:'+[...questionPages.map(s=>s.toLowerCase()),'emails?','inbox','mailbox','calender','schedule','agenda',
    'agents','contacts','documents','spreadsheets','presentations','shared files','starred files','chat history']
    .sort((a,b)=>b.length-a.length).join('|')+')\\b','g');
  const numbers=['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
  const ordinal=['first','second','third','fourth'];
  const unique=list=>[...new Set(list)];
  const capacity='Up to four views fit at once. Which view should I replace?';
  // Resolve the whole instruction against one snapshot. A partial or
  // ambiguous match must never rearrange the other panes.
  function screenAction(text,active,previous,{shown=active,stacked=false,focus,visuals=new Map()}={}){
    if(/^(?:restore|reopen|bring back|undo)(?: the| my)? (?:previous |last |closed )?(?:layout|split|screens|views|screen layout|screen change)$|^(?:bring (?:them|the screens|the views) back|show (?:my |the )?(?:views|screens) again|undo (?:that |the )?close)$/.test(text))
      return previous.length?{views:previous}:null;
    if(!active.length)return;
    if(/^(?:go |take me |return |switch )?(?:back )?to (?:just )?(?:the |my )?(?:orb|call|scout)(?: only)?$|^clear (?:my |the )?screen$|^(?:no (?:more )?(?:screens|views)|put (?:them|those|these) away|close (?:all )?(?:the )?screens and (?:go )?back to (?:the )?(?:orb|call))$/.test(text))
      return {views:[],drop:active};
    const dismiss=/^(?:close(?: out(?: of)?)?|shut(?: down)?|dismiss|clear|hide|drop|remove|get rid of|take away|put away|stop showing|exit) (.+)$/.exec(text)
      || /^take (.+?) (?:away|down|off(?: (?:the |my )?screen)?)$/.exec(text);
    const keep=/^(?:leave only|keep (?:only|just)|only keep|show only|only show|just show|focus on) (.+)$/.exec(text);
    if(!dismiss && !keep)return;
    let what=(dismiss||keep)[1].replace(/ (?:from|off) (?:my |the |this )?(?:screen|call|layout|grid)$/,'');
    const except=/^(?:everything|all|all (?:the )?(?:views|screens|panes|panels)) (?:but|except(?: for)?) (.+)$/.exec(what);
    if(dismiss && /^(?:all )?(?:the )?others?(?: screens| views| panes| panels)?$/.test(what)){
      const selected=shown.length===1?shown[0]:focus;
      if(!shown.includes(selected))return {notice:'Which screen should I keep?'};
      return {views:[selected],drop:active.filter(k=>k!==selected)};
    }
    if(except)what=except[1];
    else if(dismiss && /^(?:(?:all |both )?(?:(?:of )?(?:my|the|these|those|your|open|current) )*(?:panels|screens|views|windows|panes|them)|all|everything|all of (?:them|these|those)|both)$/.test(what))
      return {views:[],drop:active};
    if(dismiss && /^(?:all )?(?:the )?(?:generated (?:screens|views|panels)|visuals|canvases)$/.test(what))
      return {views:active.filter(k=>visuals.has(k)===!!except),drop:active.filter(k=>visuals.has(k)!==!!except)};
    const normalize=s=>s.toLowerCase().replace(/[-–—]/g,' ').replace(/\s+/g,' ').trim();
    const unknown={notice:'Which screen? You can use its name or number.'};
    const resolve=part=>{
      const key=normalize(part).replace(/^(?:(?:my|the|your|our) )+/,'')
        .replace(/^(?:screens?|panes?|panels?|views?|ones?) (?:on (?:the )?|in (?:the )?|number )?/,'')
        .replace(/ (?:side|corner|one|pane|screen|window|panel|view|tab)s?$/,'');
      const slot=ordinal.indexOf(key);
      if(slot>=0)return shown[slot];
      if(/^(?:[1-4]|one|two|three|four)$/.test(key))return shown[(Number(key)||numbers.indexOf(key))-1];
      if(key==='last')return shown.at(-1);
      if(/^(?:this|that|current|selected|focused|it|screen|view|pane|panel)$/.test(key))
        return shown.length===1?shown[0]:shown.includes(focus)?focus:undefined;
      const corner=key.replace(/^upper /,'top ').replace(/^lower /,'bottom ');
      const positions=shown.length===4?['top left','top right','bottom left','bottom right']:
        shown.length===3?['left','top right','bottom right']:stacked?['top','bottom']:['left','right'];
      if(positions.includes(corner))return shown[positions.indexOf(corner)];
      const native=destinations.get(key);
      const matches=active.filter(k=>{
        const p=visuals.get(k)?.visual;
        return p?[p.name,p.title].some(s=>s && normalize(s)===key):k===native||normalize(k)===key;
      });
      if(matches.length)return matches.length===1?matches[0]:undefined;
      const byType=active.filter(k=>{
        const p=visuals.get(k)?.visual;
        if(!p)return false;
        if(/^(graph|plot|chart)$/.test(key))return p.plot || ['plot','curve','series'].includes(p.type);
        if(key==='calculator')return p.type==='canvas';
        if(key==='model'||key==='3d model')return p.space || p.type==='model';
        if(key==='simulation')return p.scene || p.type==='fall';
        return p.type===key;
      });
      if(byType.length===1)return byType[0];
      return byType.length?undefined:native;
    };
    const whole=resolve(what);
    const targets=whole?[whole]:unique(what.replace(/, and /g,', ').split(/\s*(?:,|&|\+)\s*| (?:and|plus) /).map(resolve));
    if(!targets.every(Boolean)){
      if(dismiss && (targets.some(Boolean)||/\b(?:screens?|views?|panes?|panels?|left|right)\b/.test(what) ||
        /^(this|that|it)$/.test(what)||[...visuals.values()].some(({visual:p})=>normalize(p.name)===normalize(what))))return unknown;
      return;
    }
    if(keep || except){
      if(except && targets.some(k=>!active.includes(k)))return unknown;
      return targets.length>limit?{notice:capacity}:{views:targets};
    }
    return {views:active.filter(k=>!targets.includes(k)),drop:targets};
  }
  function plan(input,active=[],recent=[],previous=[],context){
    // Voice transcripts often lose spaces, add punctuation, or split a request
    // into sentences. Keep the split instruction separate from the app names.
    let text=input.toLowerCase().trim().replace(/\s+/g,' ').replace(/[.?!]+$/,'')
      .replace(/[, ]+please$/,'').replace(/\be-mail/g,'email')
      .replace(/^(?:(?:hey[ ,]+)?scout[ ,]+|(?:ok(?:ay)?|please|now|then|and then|next)[ ,]+|(?:can|would|could|will) (?:you|u) |i (?:want|need) you to |go ahead and )+/,'')
      .replace(/ for me$/,'').replace(/\b(now|then|also), /g,'$1 ')
      .replace(/[,.;] (?=(?:and )?(?:open|show|add|bring up|pull up|put) )/g,' and ').replace(/\band and /g,'and ')
      .replace(/\b(?:split[- ]?(?:screens?|views?|mode)|side[- ]by[- ]side|multi[- ]?view)(?: mode)?\b/g,'split screen')
      .replace(/\bsplit (?:the |my |this )?(?:screen|view|display)\b/g,'split screen')
      .replace(/\b(?:in|as) (?:a |another |the )?split$/,'in split screen')
      .replace(/^(?:open|add|show) (?:a |another |a new )?split (?:for|with) /,'add ')
      .replace(/ (?:and )?then split screen (?:with |and )?/,' and ')
      .replace(/^(.+?) on (?:the |my )?(left|right)(?: side)? and (.+?) on (?:the |my )?(right|left)(?: side)?$/,
        (all,a,first,b,last)=>first===last?all:first==='left'?a+' and '+b:b+' and '+a)
      .replace(/^(?:go |switch |change |move )?from (?:\d+|one|two|three|four)(?: views?| screens?)? to /,'switch to ')
      .replace(/^(?:open|add|bring up|show) (?:me )?(?:a |the )?(?:new|another|second|third|fourth) (?:screen|view|pane) (?:for|with|showing) /,'add ')
      .replace(/^switch from (.+) to (.+)$/,'replace $1 with $2').trim();
    const direct=screenAction(text,active,previous,context);
    if(direct)return direct;
    // A grid can be requested before or after the app list. Keep any
    // history when filling empty slots, but explicit lists always win.
    const fill=count=>unique([...active,...recent,...(count===limit?grid:names)]).slice(0,count);
    text=text.replace(/\b(?:(?:2|two)[ -]?(?:x|×|by)[ -]?(?:2|two)|(?:4|four)[ -]way|quad)(?: (?:grid|split screen|layout|view))?\b/g,'four views')
      .replace(/\b(4|four)[ -](?:view|pane|screen)s? (?:grid|layout)\b/g,'four views')
      .replace(/^split screen (?:in|into) (?:4|four)(?: (?:views|screens|panes))?([.,: ]+|$)/,(_,sep)=>sep?'show ':'show four views')
      .replace(/^(?:show|give|open|use|make|display) (?:me )?(?:a |the )?four views (?:with|of|for|showing) /,'show ')
      .replace(/ (?:in|on|as|using) (?:a |the )?(?:grid(?: view| layout)?|(?:4|four) (?:views|screens|panes))$/,'')
      .replace(/^(?:show|give|open|use|make|display) (?:me )?(?:a |the )?(?:all (?:four|4)|(?:four|4) views)$/,'show four views');
    const result=(keys,extra={})=>{
      const views=unique(keys);
      return views.length>limit?{notice:capacity}:{views,...extra};
    };
    const label=token=>{
      const word=token.trim().replace(/^(?:(?:my|the|a|an|our|all|your) )+/,'')
        .replace(/ (?:view|screen|pane|page|tab|window|app|panel)s?$/,'');
      const index=ordinal.indexOf(word);
      const slot=/^(?:(?:view|screen|pane|window) )?([1-4]|one|two|three|four)$/.exec(word);
      if(index!==-1)return active[index];
      if(slot)return active[(Number(slot[1])||numbers.indexOf(slot[1]))-1];
      if(word==='last')return active.at(-1);
      if(word==='dashboard' && active.includes('Dashboard') && !/\bmy dashboard\b/.test(text))return 'Dashboard';
      return destinations.get(word);
    };
    // A task still needs Scout's answer even when the pages are an exact match.
    const reviewVerb=/^(?:compare|review|check|go over|walk me through|go through|look at)$/;
    const list=source=>{
      const parts=source.replace(/[,.;]? (?:and )?then (?:please )?/g,' and ').replace(/, (?:and|plus) /g,',').split(/\s*(?:,|&|\+|\/)\s*| (?:and|plus|with|alongside|next to|beside|as well as|together with|against|versus|vs\.?) /);
      const items=parts.flatMap(p=>{
        if(label(p))return [label(p)];
        const part=p.replace(/^(?:also |show (?:me )?|open (?:up )?|add |pull up |bring up |check |look at |review |go over |put |display )+/,'').trim();
        const key=label(part);
        // Speech recognition can drop every comma between app names.
        return key?[key]:part.replace(/^(?:my|the) /,'').split(' ').map(word=>destinations.get(word));
      });
      return items.every(Boolean)?unique(items):null;
    };
    if(/^(?:close|hide|dismiss|exit) (?:the |all )?(?:workspace|everything|all|views|screens|panes|all views|all screens)$|^(?:go )?back to (?:the )?(?:call|scout|orb)$/.test(text))
      return active.length?result([]):null;
    if(/^(?:(?:go )?back to |restore |show |reopen )(?:the |my )?(?:previous |last )?(?:layout|split|views|screens|multiview)$/.test(text))
      return previous.length?result(previous):null;
    let m=/^(?:(?:go |take me |switch |show |show me |give me |open |use |make it |reduce |shrink |expand |return |change |set |down |up |just |back |to |only |the )+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|all four|all 4|single|dual|triple|quad)(?: (?:views?|screens?|panes?|windows?|columns?))?(?: (?:only|please|at once))?$/.exec(text);
    if(m && (/\b(?:views?|screens?|panes?|windows?|columns?)\b/.test(text)||active.length&&/\b(?:back|switch|reduce|expand|down|up|make it|return|just|only)\b/.test(text))){
      const count=({'all four':4,'all 4':4,single:1,dual:2,triple:3,quad:4})[m[1]]??(/^\d+$/.test(m[1])?Number(m[1]):numbers.indexOf(m[1]));
      if(count>limit)return {notice:capacity};
      return result(fill(count));
    }
    if(/^(?:max it out|show all four|show all 4|show everything together|show all views)$/.test(text))
      return result(fill(limit));
    if((m=/^(replace|swap|switch|change) (.+?) (?:for|with|to|and) (.+)$/.exec(text))){
      const from=label(m[2]),to=label(m[3]);
      if(from && to && active.includes(from)){
        if(active.includes(to))return result(active.map(p=>p===from?to:p===to?from:p));
        return result(active.map(p=>p===from?to:p));
      }
    }
    if((m=/^(?:make|move|bring|put) (.+?) (?:to the |the |to )?(?:front|first|main|primary|left|main view|primary view|main screen)$/.exec(text))){
      const key=label(m[1]);
      if(key)return result([key,...active]);
    }
    // "Open X" navigates. "Open X in split screen" adds X, even if
    // the caller did not repeat the names of the panes already on screen.
    const side=/ (?:on|to|in) (?:the |my )?(left|right)(?: hand)?(?: side| pane| panel| screen)?$/.exec(text);
    const relative=/ (?:alongside|next to|beside|along with|with) (?:it|this|that|this one|them|these|those|both(?: of them)?|all of them|the others?|(?:the |my )?(?:current|other|existing) (?:view|screen|pane|page|one)s?)$/;
    const extra=/ (?:too|also|as well|(?:in|on|as) (?:an? |the )?(?:new|another|other|separate|second|third|fourth|next) (?:view|screen|pane|panel|window|side|half))$/;
    const split=/\bsplit screen\b|^split (?!from )/.test(text);
    if(side)text=text.slice(0,side.index);
    if(split){
      text=text
        .replace(/^(?:(?:show|give|make|use|open|do|put|start|in)(?: me)? (?:a |the )?)?split screen[, :]+(?:it |this )?(?:and |of |for |between |with |by )?/,'')
        .replace(/^split (?:it |this |that )?(?:between |with |and )?/,'')
        .replace(/,? (?:in|on|to|as|using|into) (?:a |the |another )?split screen\b/g,'')
        .replace(/ split screen (?:with |for )?(?=(?:open|show|add|put) )/g,' ')
        .replace(/,? split screen(?: with (?:this|it|that))?$/,'')
        .replace(/ split screen with /,' beside ')
        .replace(/(?:,? and| while) (?:keep|leave) (.+) (?:open|visible)$/,' beside $1')
        .replace(/^(?:open|show|put|display|bring up) (?:it|this|them) with /,'add ')
        .trim();
    }
    const here=/ (?:in here|here|in (?:this|the) call)$/;
    const alongside=!!side || relative.test(text) || extra.test(text) || here.test(text);
    text=text.replace(here,'');
    text=text.replace(relative,'').replace(extra,'')
      .replace(/ (?:together|at (?:the )?same time|all at once|at once)$/,'')
      .replace(/^(?:keep|leave) (.+?) (?:open|visible) (?:and |while )/,'show $1 and ')
      .replace(/^(?:open up|pull up|display|put|place|load|launch|bring up|bring in) /,'open ');
    const match=/^(close (?:everything|all|all views) (?:but|except)|show (?:me )?(?:just|only)|keep only|go back to|back to|switch to|return to|focus on|zoom in on|full ?screen|expand|only|just|keep|close|hide|dismiss|remove|drop|take away|add|also (?:open|show|bring up)|include|bring back|show(?: me)?|open|view|go to|take me to|compare|check|look at|review|go over|walk me through|go through) (.+)$/.exec(text);
    const verb=match?.[1]||'';
    let subject=match?.[2]||text;
    const only=/ (?:only|alone|by itself|full ?screen)$/.test(subject);
    subject=subject.replace(/ (?:only|alone|by itself|full ?screen)$/,'');
    const anchor=/^(.+?) (next to|beside|with) (.+)$/.exec(subject);
    if(anchor && (anchor[2]!=='with' || split) && label(anchor[3]) && list(anchor[1]) &&
       (active.includes(label(anchor[3])) || /^(?:put|place) /i.test(input)))subject=anchor[3]+' and '+anchor[1];
    const keys=list(subject);
    const review=reviewVerb.test(verb) || /\b(?:check|look at|review|go over) /.test(subject);
    const adding=alongside || /^(add|also |include|bring back)/.test(verb);
    const extend=targets=>adding || (split && !only && targets.length===1);
    if(!keys){
      // Keep the complete task for the workspace agent. Only the visual
      // context is chosen here, and only for explicit workspace requests.
      const task=what=>result(extend([what])?[...active,what]:[what],{review:true});
      if(/^(?:when am i (?:free|available|busy)|am i (?:free|available|busy)|(?:check|show|find) (?:my )?(?:availability|free time|open slots)|(?:schedule|book|reschedule) (?:a |an |the |my )?(?:meeting|event|call))\b/.test(text))
        return task('Calendar');
      const create=/^(?:create|make|start|set up) (?:a |an |the |my )?(?:new )?(task|note|bot|agent|automation|trigger|document|doc|sheet|spreadsheet|presentation|form|chart|drawing|database|snippet|folder|event|meeting|contact)\b/.exec(text);
      if(create)return task(({event:'Calendar',meeting:'Calendar',contact:'CRM'})[create[1]] || label(create[1]));
      if(!/^(?:compare|cross[- ]check|check|review|go over|go through|look at|walk me through|show|list|summari[sz]e|what(?:'s|’s| is| are| do)|which|when|how many) /.test(text) &&
         !(verb==='open' && (split || /\band (?:check|review|show|look at|go over)\b/.test(text))))return null;
      if(/[:@"“”/]|\b(?:instead|except|without|not|don['’]t|never|send|write|draft|delete|save|archive|about|containing|called|named|titled|subject)\b/.test(text))return null;
      const targets=unique((text.match(sections)||[]).map(label).filter(Boolean));
      if(!targets.length || (targets.length===1 && targets[0]==='Mail' && !split && !adding))return null;
      if(targets.length>1 && !/\b(?:and|with|against|versus|vs|alongside|beside|between|to)\b/.test(text))return null;
      return result(extend(targets)?[...active,...targets]:targets,{review:true});
    }
    if(['close','hide','dismiss','remove','drop','take away'].includes(verb)){
      if(!active.length)return null;
      return result(active.filter(p=>!keys.includes(p)),{drop:keys});
    }
    if(side && keys.length===1){
      const rest=active.filter(name=>name!==keys[0]);
      return result(side[1]==='left'?[...keys,...rest]:[...rest,...keys],{review});
    }
    if(extend(keys)){
      const named=!/\b(?:first|second|third|fourth|last|one|two|three|four|\d+)\b/.test(subject);
      return result([...active,...keys],{review,additive:named});
    }
    if(!verb && keys.length===1 && !only)return null;
    // Bare Mail folder names have a different meaning while in the inbox.
    if(active.includes('Mail') && keys.length===1 && /^(?:show|show me|open|view|go to|switch to|check)$/.test(verb) &&
       /^(?:the |my )?(?:trash|starred|shared)(?: folder)?$/.test(subject))return null;
    if(/^(?:open|show|show me)$/.test(verb) && /^(?:the )?(?:first|second|third|fourth|last|\d+)$/.test(subject))return null;
    // Single Mail requests belong to the richer mail navigator (folders,
    // filters, reading and drafting). An explicit focus request isolates it.
    if(keys.length===1 && active.length>1 && /^(show|show me|open)$/.test(verb) && /^(my |the )?mail$/.test(subject))return result(keys);
    if(keys.length===1 && keys[0]==='Mail' && !only &&
       !/^(?:only|just|keep|show (?:me )?(?:just|only)|close |switch to|focus on|expand|full|zoom|back to|go back to|return to)/.test(verb))return null;
    return result(keys,{review});
  }

  function viewIcon(name){
    const apps={
      Mail:['mail'],CRM:['people','#7dbaff'],Calendar:['calendar'],Tasks:['form'],Meetings:['video'],
      Calls:['phone','#68c6e1'],Messages:['message'],Files:['folder'],Bots:['agents','#92d6bc'],
      Skills:['skill','#e5b670'],Automations:['workflow','#bf9cff'],Triggers:['bell'],
      Code:['code','#80adff'],Simulations:['simulation','#82bfff'],Organizations:['building','#ebb669'],
      Plugins:['plug'],Activity:['activity'],Space:['recent'],Shared:['link'],Starred:['star','#f3c563'],
      Home:['home','#83b6ff'],Trash:['trash','#ef929c'],Web:['link','#68b4fa'],Dashboard:['chart','#85b9ff'],
      Reports:['chart','#85b9ff'],Lists:['folder','#ebb669'],Directory:['people','#7dbaff'],
      Watchlist:['sheet','#65c993'],Review:['review','#b897ed'],Drafts:['draft','#ef91b8'],Scheduled:['scheduled','#b897ed'],
      Companies:['building','#ebb669'],Deals:['people','#65c993'],Deadlines:['deadline','#efae84'],Checklist:['form','#79cdb5'],Usage:['chart','#72bfee']
    };
    const [glyph,color]=apps[name] || [];
    const type={PDFs:'PDF',Databases:'Database',Snippets:'Snippet',Chats:'Chat'}[name];
    const icon=type ? workspaceTabIcon(type) : ['Mail','Calendar','Tasks','Messages','Meetings'].includes(name)
      ? workspaceTabIcon(pages[name].view,glyph) : workspaceAppIcon(glyph || name.slice(0,-1).toLowerCase());
    if(color)icon.style.color=color;
    if(name==='Starred')icon.style.fill=color;
    if(name==='Chats')icon.style.color='#83b6ff';
    return icon;
  }

  function create({dialog,surface,stage,pointer,closeButton,signal,change,interact,discarded,showFileMode}){
    const frames=new Map();
    let active=[],recent=[],previous=[],displayed=[],promoted,suspended=false;
    const canvasHistory={};
    let expanded;
    const fileViews=new Set([...scoutVisuals.slots,'Docs','Sheets','Charts','Slides','Notes','Snippets','Forms','PDFs','Drawings','Databases']);
    // Expansion is a presentation change. Never rebuild the layout, unload
    // another editor, or change the user's previous-layout history.
    function exitFile(){
      if(!expanded)return;
      const {origin}=expanded;
      expanded=null;
      delete dialog.dataset.expandedFile;
      resize();
      return origin;
    }
    function restoreFile(){
      const origin=exitFile();
      if(!origin)return false;
      if(origin!==dialog.dataset.view)showFileMode(origin);
      return true;
    }
    function toggleFile(name,frame){
      if(suspended || frames.get(name)!==frame || !displayed.includes(name) || !dialog.open || surface.inert)return;
      if(restoreFile())return;
      expanded={name,origin:dialog.dataset.view};
      dialog.dataset.expandedFile=name;
      pointer.hidden=true;
      if(expanded.origin!=='Fullscreen')showFileMode('Fullscreen');
      resize();
    }
    const visual=name=>scoutVisuals.slots.includes(name);
    // Keep only the current set of visual results. A user can bring back a
    // removed panel or replace an app from Manage views without asking again.
    let visuals=new Map();
    const label=name=>visuals.get(name)?.visual.name || name;
    function paint(name,frame){
      const data=visuals.get(name),win=frame.contentWindow;
      if(!data || frame.hidden || !win?.scoutShowOutput || frame.painting===data ||
          frame.contentDocument.querySelector('.scout-visual')?.dataset.reply===data.id)return;
      const valid=()=>!signal.aborted && !suspended && visuals.get(name)===data &&
        frames.get(name)===frame && frame.contentWindow===win && !frame.hidden;
      frame.painting=data;
      win.scoutShowOutput(data,valid).then(anchor=>{
        if(anchor && valid())data.ready(anchor,frame);
      }).catch(()=>{}).finally(()=>{if(frame.painting===data)delete frame.painting;});
    }
    // The parent owns links to saved sheets. A visual frame never opens
    // storage, starts an Office engine, or requests workspace credentials.
    window.addEventListener('storage',()=>queueMicrotask(refreshSeries),{signal});
    const readings=new WeakMap();
    function refreshSeries(){
      if(signal.aborted || suspended)return;
      for(const link of new Set(displayed.map(k=>visuals.get(k)?.sheet).filter(Boolean)))refreshLink(link);
    }
    function refreshLink(link){
      const reading=readings.get(link);
      const file=scoutStoredFile(link.id);
      const stamp=file?.type==='Sheet'?(file.officeBlob || file.updated):null;
      if(stamp===link.stamp){readings.delete(link);return;}
      if(reading && reading.stamp===stamp)return;
      const ticket={stamp};
      readings.set(link,ticket);
      const update=async()=>{
        if(!file || file.type!=='Sheet')return;
        const book=await chartWorkbook(file,undefined,scoutCallCalculate);
        return scoutVisuals.fromSheet(book.read(link.tab),file.name+' · '+link.tab,link.request);
      };
      update().catch(()=>null).then(result=>{
        if(readings.get(link)!==ticket)return;
        readings.delete(link);
        if(signal.aborted || suspended || !displayed.some(k=>visuals.get(k)?.sheet===link))return;
        const group=[...visuals].filter(([,data])=>data.sheet===link);
        const panels=result?.panels || [];
        const channels=scoutVisuals.link(panels);
        channels[0]?.select(group[0][1].channel?.x);
        const id=crypto.randomUUID();
        link.stamp=stamp;
        for(const [key,data] of group){
          const i=data.sourceIndex;
          const panel=panels[i] || {name:data.visual.name,title:'Source changed',
            type:'text',text:result?.text || 'This range is no longer available. Check the source worksheet.'};
          visuals.set(key,{...data,visual:panel,session:{},channel:channels[i],id,ready:()=>{}});
          if(displayed.includes(key))paint(key,frames.get(key));
        }
      });
    }
    window.addEventListener('scout:reveal-canvas',event=>{
      if(!event.detail || suspended || !['Miniplayer','Minimize'].includes(dialog.dataset.view) ||
         !displayed.some(k=>visuals.get(k)?.messageId===event.detail))return;
      event.preventDefault();
      showFileMode('Window');
    },{signal});
    function present({id,presentation:{panels,sheet},webCitations},ready,layout,append=false){
      const native=layout || active.filter(v=>!visual(v));
      // Adding an independent tool must not reconstruct the existing panels
      // from the model's reply. Keep their exact sessions, ordering and sources.
      const adding=append && active.some(visual) && panels.length===1;
      if(adding && active.length>=limit)return capacity;
      const slots=adding?scoutVisuals.slots.filter(k=>!active.includes(k)):scoutVisuals.slots;
      const clock=panels[0].fall && scoutVisuals.clock(panels[0].fall);
      const channels=scoutVisuals.link(panels);
      const sessions=scoutCanvas.sessions(panels);
      // Follow a generated numeric readout as the user adjusts a calculator.
      // Never overwrite spoken prose, chat history or a subsequent reply.
      panels.forEach((p,i)=>{
        if(p.type!=='canvas')return;
        const caption=dialog.querySelector('.voice-caption');
        let last,prior;
        sessions[i].readout=(line,results)=>{
          const reply=canvasHistory.reply;
          // A live answer can replace the default totals. Resume tracking
          // when its value changes, including on a slider drag or undo.
          if(visuals===next && caption && prior && reply && caption.textContent===reply.text &&
              p.outputs.some((o,i)=>reply.outputs.includes(o) && !Object.is(prior[i],results[i]))){
            caption.textContent=line;
            canvasHistory.reply=null;
          }else if(last && last!==line && caption?.textContent===last && visuals===next)caption.textContent=line;
          last=line;
          prior=results;
        };
      });
      const next=!adding && visuals.size && [...visuals.values()].every(v=>v.id===id)?visuals:
        new Map(panels.map((visual,i)=>[slots[i],{visual,id,messageId:id,sourceIndex:i,clock,sheet,session:{...sessions[i],sources:webCitations},channel:channels[i],sources:webCitations,ready}]));
      const available=[...next.keys()].slice(0,limit-native.length);
      const old=visuals;
      if(adding)for(const [k,v] of old)if(!next.has(k))next.set(k,v);
      visuals=next;
      const error=available.length && apply({views:[...(adding?active:native),...available]});
      if(error){visuals=old;return error;}
      for(const v of old.values())if(v.clock && ![...next.values()].some(n=>n.clock===v.clock))v.clock.stop();
      if(adding)return;
      const keep=name=>!visual(name) || next.has(name);
      previous=previous.filter(keep);
      recent=recent.filter(keep);
      // Keep empty visual frames warm when a lesson shrinks and expands.
      // apply() still evicts them for any new app at the four-frame limit.
      for(const name of old.keys())if(!next.has(name)){
        const f=frames.get(name);
        if(f?.hidden)f.contentWindow?.scoutClearVisual?.();
      }
      if(available.length && available.length<next.size)return 'I kept the open apps. The remaining visuals are in Manage views.';
      if(!available.length)return 'All four views are in use. Choose a visual in Manage views to replace one.';
    }
    const menuIcon=name=>viewIcon(visual(name)?'Dashboard':name);
    const header=dialog.querySelector('header');
    const options=dialog.querySelector('.voice-options');
    const modes=dialog.querySelector('#voice-views');
    const switcher=document.createElement('button');
    switcher.textContent='Manage views';
    switcher.setAttribute('aria-controls','live-picker');
    const panel=document.createElement('section');
    panel.id=panel.className='live-picker';
    panel.ariaLabel='Manage views';
    panel.hidden=true;
    // The picker belongs to the call, including before the first pane is mounted.
    modes.prepend(switcher);
    dialog.querySelector('.voice-view').append(panel);
    switcher.setAttribute('aria-expanded','false');
    signal.addEventListener('abort',()=>{switcher.remove();panel.remove();},{once:true});
    // Use the mounted reader's own return action. This preserves scroll,
    // filters and drafts and never navigates the parent tab's history.
    function returnControl(name){
      if(!displayed.includes(name) || surface.inert)return;
      const doc=frames.get(name)?.contentDocument;
      if(!doc || doc.querySelector('dialog[open]'))return;
      const controls=doc.querySelectorAll('.comm-mail-surface.drill .comm-back,.conversation-open .slack-header .chat-header-back,.messages-thread:not([hidden]) .messages-thread-header > button:first-child,.scout-output-tools button[aria-label^="Back to "]');
      return [...controls].find(button=>!button.disabled && button.getClientRects().length);
    }
    function back(name){
      const control=returnControl(name);
      if(!control)return false;
      interact(name);
      control.click();
      return true;
    }
    function toggle(open,replacing){
      panel.hidden=!open;
      switcher.setAttribute('aria-expanded',String(open));
      if(!open)return;
      const title=document.createElement('div');
      title.className='live-picker-title';
      const heading=document.createElement('strong');
      heading.textContent=replacing?'Replace a view with '+label(replacing):'Manage views';
      const dismiss=document.createElement('button');
      dismiss.type='button';
      dismiss.ariaLabel='Close Manage views';
      dismiss.append(outlineIcon('close'));
      dismiss.onclick=()=>{toggle(false);options.focus();};
      title.append(heading,dismiss);
      panel.replaceChildren(title);
      const row=(label,action)=>{
        const button=document.createElement('button');
        button.type='button';
        button.textContent=label;
        button.onclick=()=>{toggle(false);options.focus();change(action);};
        return button;
      };
      if(replacing){
        for(const name of active){
          const action=row('Replace '+label(name),{views:active.map(v=>v===name?replacing:v),drop:[name]});
          action.prepend(menuIcon(name));
          panel.append(action);
        }
        const cancel=row('Cancel',null);
        cancel.onclick=()=>toggle(true);
        panel.append(cancel);
        panel.querySelector(':scope > button').focus({preventScroll:true});
        return;
      }
      const filter=document.createElement('input');
      filter.type='search';
      filter.ariaLabel=filter.placeholder='Find a view';
      filter.oninput=()=>{
        const term=filter.value.trim().toLowerCase();
        for(const group of panel.querySelectorAll('.live-choice'))group.hidden=!group.dataset.terms.includes(term);
        panel.scrollTop=0;
      };
      panel.append(filter);
      for(const name of displayed){
        if(visual(name) || !returnControl(name))continue;
        const action=row('Back to '+(name==='Mail'?'email list':name==='Messages'?'conversations':name),null);
        action.prepend(outlineIcon('previous'));
        action.onclick=()=>{toggle(false);options.focus();back(name);};
        panel.append(action);
      }
      for(const name of [...active,...[...visuals.keys(),...choices].filter(p=>!active.includes(p))]){
        const group=document.createElement('div');
        group.className='live-choice';
        group.dataset.terms=[label(name).toLowerCase(),name.toLowerCase(),...[...destinations].filter(([,v])=>v===name).map(([key])=>key)].join(' ');
        const selected=active.includes(name);
        const action=selected?{views:active.filter(p=>p!==name),drop:[name]}:{views:[...active,name]};
        const main=row(label(name),selected?{views:[name,...active.filter(p=>p!==name)]}:action);
        main.prepend(menuIcon(name));
        if(selected)main.title='Move '+label(name)+' first';
        const control=row('',action);
        control.ariaLabel=control.title=(selected?'Remove ':'Add ')+label(name);
        control.setAttribute('aria-pressed',String(selected));
        control.append(document.createElement('span'));
        if(!selected && active.length>=limit){
          main.onclick=control.onclick=()=>toggle(true,name);
          control.ariaLabel=control.title='Replace a view with '+label(name);
        }
        group.append(main,control);
        panel.append(group);
      }
      if(active.length>1)panel.append(row('Only '+label(active[0]),{views:[active[0]]}));
      if(previous.length)panel.append(row('Previous layout',{views:previous}));
      panel.scrollTop=0;
      dismiss.focus({preventScroll:true});
    }

    switcher.onclick=()=>{
      // Close the regular call-mode menu before opening its workspace submenu.
      if(!modes.hidden)options.click();
      toggle(true);
    };
    dialog.addEventListener('keydown',e=>{
      if(e.key==='Escape' && !panel.hidden){
        e.preventDefault();toggle(false);options.focus();
      }
    },{signal});
    dialog.addEventListener('pointerdown',e=>{
      if(!panel.hidden && !panel.contains(e.target) && !switcher.contains(e.target))toggle(false);
    },{signal});
    dialog.addEventListener('focusin',e=>{
      if(!panel.hidden && !panel.contains(e.target))toggle(false);
    },{signal});
    function resize(){
      if(!active.length || surface.hidden || suspended)return;
      const gap=parseFloat(getComputedStyle(surface).gap);
      const filesOnly=active.every(name=>fileViews.has(name));
      // Fit the entire live grid, including Scout's pointer, inside the
      // Meetings-sized frame. Keep the controls outside the scaled region.
      surface.removeAttribute('data-fit');
      if(dialog.dataset.view==='Miniplayer'){
        const width=active.length>1?760+gap:380;
        const rowHeight=filesOnly?300:220;
        const height=active.length>2?2*rowHeight+gap:rowHeight;
        const scale=Math.min(1,(stage.clientWidth-16)/width,stage.clientHeight/height);
        surface.style.setProperty('--preview-scale',scale>0?scale:1);
      }else surface.style.removeProperty('--preview-scale');
      let w=surface.clientWidth,h=surface.clientHeight;
      // Use the space left by the Calls sidebar, not the browser width, to
      // size the grid. Scale the shared surface so pointer and hit targets
      // use the same coordinate system. Leave phone navigation and zoom alone.
      const generated=active.some(visual);
      const desktop=window.innerWidth>760;
      const fitGrid=!expanded && w>0 && h>0 && (desktop && dialog.dataset.view==='Window' ||
        /^(Window|Fullscreen)$/.test(dialog.dataset.view) && (generated && (filesOnly || w>=600) ||
          desktop && active.some(name=>fileViews.has(name))));
      // The interactive chart header wraps at 600px. Saved workbooks need
      // enough height for a heading, eight compact rows and sheet tabs.
      const tileWidth=generated && desktop?610:380;
      const tileHeight=active.some(name=>fileViews.has(name))?300:215;
      const stack=active.length===2 && w<600 && h>=Math.max(460,2*tileHeight)+gap;
      if(fitGrid){
        const minWidth=active.length===1 || stack?tileWidth:2*tileWidth+gap;
        const minHeight=active.length>2 || stack?2*tileHeight+gap:tileHeight;
        const fit=Math.min(1,w/minWidth,h/minHeight);
        if(fit<1){
          surface.style.setProperty('--fit-width',w+'px');
          surface.style.setProperty('--fit-height',h+'px');
          surface.style.setProperty('--fit-scale',fit);
          surface.setAttribute('data-fit','');
          w=surface.clientWidth;h=surface.clientHeight;
        }
      }
      const columns=fitGrid ? (stack?1:2) :
        w>=(filesOnly?320:760)+gap && !(filesOnly && active.length===2 && w<600 && h>=420+gap)?2:1;
      const rows=fitGrid || h>=(filesOnly?340:columns===2?420:460)+gap?2:1;
      const capacity=columns*rows;
      displayed=active.slice(0,capacity);
      if(active.length<=capacity)promoted=null;
      if(active.length>capacity && promoted && !displayed.includes(promoted))displayed[capacity-1]=promoted;
      if(expanded)displayed=[expanded.name];
      surface.dataset.count=displayed.length;
      surface.classList.toggle('stacked',columns===1);
      // The narrow side of a 1.56fr / 1fr split must fit its own toolbar.
      surface.classList.toggle('even-split',fitGrid ? (w-gap)/2.56<tileWidth : w<970);
      for(const [name,f] of frames){
        const slot=displayed.indexOf(name);
        const returning=f.hidden && slot>=0;
        if(slot<0 && !f.hidden && visual(name))f.contentDocument?.querySelector('video.call-media,.canvas-film video')?.pause();
        f.hidden=slot<0;
        f.inert=slot<0;
        if(returning)f.contentWindow?.scoutRefreshPreview?.();
        if(slot>=0 && visual(name))paint(name,f);
        f.style.order=String(slot);
        f.dataset.slot=String(slot+1);
        // The tall pane in a three-way split cannot infer the height of
        // the two smaller panes from its own media queries.
        f.contentDocument?.documentElement?.toggleAttribute('data-scout-three',displayed.length===3);
        const zoomed=expanded?.name===name;
        if(zoomed!==f.hasAttribute('data-file-expanded')){
          f.toggleAttribute('data-file-expanded',zoomed);
          f.contentWindow?.scoutFileExpanded?.(zoomed);
        }
      }
      const caption=displayed.length===active.length ? active.length+(active.length===1?' view':' views'):
        displayed.length+' of '+active.length;
      panel.ariaLabel='Workspace views, '+caption;
    }
    const size=new ResizeObserver(()=>{
      const mailVisible=displayed.includes('Mail');
      resize();
      if(mailVisible && !displayed.includes('Mail'))interact('resize');
      else if(!pointer.hidden)pointer.hidden=true;
    });
    signal.addEventListener('abort',()=>size.disconnect(),{once:true});
    function mount(name,initial){
      const frame=document.createElement('iframe');
      frame.title=name+' in Scout call';
      frame.dataset.scoutView=name;
      // The shell initially contains the default Home file list. Keep that
      // placeholder out of unrelated call panes while their own UI loads.
      if(!visual(name))frame.setAttribute('aria-busy','true');
      if(widgets.includes(name))frame.dataset.scoutWidget=name;
      if(templates[name])frame.scoutTemplate=templates[name];
      if(visual(name)){
        frame.scoutRefreshSeries=refreshSeries;
        frame.scoutTemplate='Explain visually ';
        frame.scoutDismiss=()=>change({views:active.filter(v=>v!==name),drop:[name]});
      }
      const params={...(pages[name] || extras[name] || {view:'Docs'})};
      if(name==='Mail' || name==='Drafts')frame.dataset.scoutMail='';
      if(name==='Mail'){
        Object.assign(params,{mailFolder:initial?.folder || 'inbox',mailAccount:initial?.provider || '',mailConnection:initial?.connectionId || ''});
      }
      // Install the bridge as soon as the native pane is interactive.
      // Plugin icons and other resources can delay load long after that.
      const mounted=new WeakSet();
      frame.scoutPaneReady=()=>{
        if(frames.get(name)!==frame || !frame.contentDocument)return;
        const doc=frame.contentDocument,win=frame.contentWindow;
        if(mounted.has(doc))return;
        if(visual(name)){
          const strip=doc.querySelector('.pane-fallback');
          if(!strip)return;
          installCallFiles(name,strip,win);
        }
        mounted.add(doc);
        doc.documentElement.toggleAttribute('data-scout-three',displayed.length===3);
        win.scoutToggleFile=()=>toggleFile(name,frame);
        win.scoutFileExpanded?.(expanded?.name===name);
        doc.addEventListener('keydown',e=>{
          if(e.key!=='Escape' || e.defaultPrevented || doc.querySelector('dialog[open],:popover-open'))return;
          if(expanded?.name===name){
            e.preventDefault();
            restoreFile();
          }else if(!e.target.closest?.('input,textarea,[contenteditable=true],form') && back(name)){
            e.preventDefault();
          }
        });
        win.synchronousTheme?.follow(window.synchronousTheme.preference,true);
        // Dictation, paste and assistive input can reach an editor without
        // a preceding pointer or key event. Yield before the next paint.
        const inputs=['pointerdown','keydown','wheel','touchstart'];
        if(visual(name)){
          inputs.push('beforeinput','input');
          // Stop a slider animation on focus so its next paint cannot undo
          // the browser's selection before the first character arrives.
          doc.addEventListener('focusin',event=>{
            if(event.target.matches('.canvas-field :is(input,select)'))interact(name,event);
          });
        }
        for(const type of inputs){
          doc.addEventListener(type,event=>{toggle(false);interact(name,event);},{capture:true,passive:true});
        }
        win.installScoutPane?.(name);
        frame.removeAttribute('aria-busy');
        if(visual(name))paint(name,frame);
      };
      frame.addEventListener('load',frame.scoutPaneReady);
      if(visual(name))frame.srcdoc=visualDocument;
      else frame.src=workspaceRoute.hrefFromParams(params);
      frames.set(name,frame);
      surface.insertBefore(frame,pointer);
    }
    function protectedPage(frame){
      if(frame.scoutDismiss)return false;
      const doc=frame.contentDocument;
      const editor=doc?.defaultView?.scoutEditorHere?.();
      return editor?.dirty?.() || editor?.busy?.() || editor?.isNew?.() ||
        doc?.querySelector('dialog[open],.mail-inline-compose:not([hidden]) form,[contenteditable=true]:focus') ||
        doc?.activeElement?.matches('input:not([type=search]),textarea');
    }
    function remove(key){
      frames.get(key)?.contentDocument?.querySelector('.scout-visual')?.disposeVisual?.();
      frames.get(key)?.remove();
      frames.delete(key);
      discarded(key);
    }
    function clear(discard){
      exitFile();
      delete dialog.dataset.liveCount;
      toggle(false);
      suspended=false;
      size.disconnect();
      surface.hidden=true;
      closeButton.remove();
      panel.ariaLabel='Manage views';
      panel.replaceChildren();
      dialog.removeAttribute('data-live-mail');
      for(const [key,f] of frames)if(discard || !protectedPage(f))remove(key);
      if(!frames.size)surface.remove();
      if(discard){
        recent=[];previous=[];
        for(const clock of new Set([...visuals.values()].map(v=>v.clock)))clock?.stop();
        visuals.clear();
      }
      else if(active.length)previous=active;
      active=[];displayed=[];
    }
    function apply({views,drop=[],notice},initial){
      if(!panel.hidden)toggle(false);
      if(notice)return notice;
      if(views.length>limit || !views.every(v=>choices.includes(v) || visual(v)) || new Set(views).size!==views.length)return capacity;
      if(!views.length){clear(false);return '';}
      // Reject the whole change before evicting anything if it would destroy
      // a dialog or editor. A hidden editor uses one of the four frame slots.
      const needed=views.filter(p=>!frames.has(p));
      const removable=[...frames.keys()].filter(p=>!views.includes(p)&&!protectedPage(frames.get(p)));
      const count=frames.size+needed.length-limit;
      if(count>removable.length)return 'Finish the open editor before replacing that view.';
      if(expanded && active.join()!==views.join())exitFile();
      for(const key of removable)if(drop.includes(key)||frames.size+needed.length>limit)remove(key);
      if(active.length && active.join()!==views.join())previous=active;
      const added=views.filter(p=>!active.includes(p));
      promoted=added.length===1 && active.every(p=>views.includes(p)) ? added[0] : null;
      active=views;
      dialog.dataset.liveCount=String(views.length);
      recent=unique([...active,...recent]);
      surface.hidden=false;
      if(!surface.isConnected){surface.append(pointer);stage.prepend(surface);}
      if(!closeButton.isConnected)header.append(closeButton);
      closeButton.ariaLabel=closeButton.title=active.length===1?'Close '+label(active[0]):'Close all views';
      surface.ariaLabel=views.join(', ');
      dialog.dataset.liveMail='';
      for(const name of needed)mount(name,initial);
      resize();
      // Observe the available space, not the grid resized by the callback.
      size.observe(stage);
      if(active.some(visual))refreshSeries();
      return '';
    }
    function ensureMail(initial){
      if(displayed.includes('Mail'))return '';
      if(active.includes('Mail'))return apply({views:['Mail',...active.filter(p=>p!=='Mail')]});
      if(active.length===limit)return capacity;
      return apply({views:initial?.kind==='folder'?['Mail']:['Mail',...active]},initial);
    }
    // When another tab is selected, keep documents and editors. No hidden
    // pane is eligible for automation, nor can it receive user input.
    function suspend(){
      if(!active.length || suspended)return;
      exitFile();
      for(const name of displayed)if(visual(name))frames.get(name)?.contentDocument?.querySelector('video.call-media,.canvas-film video')?.pause();
      suspended=true;
      toggle(false);
      size.disconnect();
      surface.hidden=true;
      closeButton.remove();
      dialog.removeAttribute('data-live-mail');
    }
    function resume(){
      if(!suspended)return;
      suspended=false;
      apply({views:active});
      refreshSeries();
    }
    function reveal(name){
      if(!active.includes(name) || suspended)return false;
      if(expanded && expanded.name!==name)exitFile();
      if(!displayed.includes(name)){promoted=name;resize();}
      return displayed.includes(name);
    }
    function visualContext(){
      if(suspended)return;
      const data=displayed.flatMap(key=>{
        const item=visuals.get(key);
        if(!item)return [];
        const {visual:p,channel,clock}=item;
        const i=channel?.values.indexOf(channel.x);
        const selected=i>=0?{columns:p.columns || [p.x,p.y],values:(p.points || p.rows)[i],unit:p.unit}:undefined;
        const interaction=frames.get(key)?.contentDocument?.querySelector('.scout-visual')?.scoutContext?.();
        return [{pane:key,name:p.name,title:p.title,type:p.type,selected,interaction,
          ...(p.fall?{height:p.fall.h,gravity:p.fall.g,seconds:clock.time}:{})}];
      });
      return data.length?data:undefined;
    }
    function replay(cmd,history,spoken){
      const save=/^save (?:this |the )?canvas (?:locally )?as (.{1,60})$/.exec(cmd);
      const load=/^(resume|restore|reopen|load|open|forget|remove) (?:my |the )?saved canvas (.{1,60})$/.exec(cmd);
      if(save || load || cmd==='list saved canvases'){
        const key='synchronous.scoutCanvasVersions',name=(save?.[1]||load?.[2])?.trim();
        const list=history();
        try{
          const all=JSON.parse(workspaceStorage.getItem(key)||'[]');
          const versions=all.filter(v=>list.some(m=>m.id===v.id));
          if(!name)return versions.length?'Saved here: '+versions.map(v=>v.name).join(', ')+'.':'No saved canvases here.';
          const saved=versions.find(v=>v.name===name);
          const rest=all.filter(v=>v!==saved);
          if(save){
            const current=active.filter(visual).map(k=>visuals.get(k));
            const id=current[0]?.messageId;
            if(!id || !list.some(m=>m.id===id))return 'Open a canvas from this conversation first.';
            if(current.some(v=>v.messageId!==id))return 'Save the panels from one answer at a time.';
            const edits=current.map(v=>({index:v.sourceIndex,data:scoutCanvas.edits(v.visual,v.session)}));
            if(edits.some(v=>!v.data))return 'Save just the editable panels. Local files, imported clips and live data are excluded.';
            if(!scoutVisuals.restore({panels:current.map((v,i)=>({...v.visual,...edits[i].data}))}))
              return 'Check the edits or save fewer panels.';
            const json=JSON.stringify([{name,id,edits},...rest]);
            if(json.length>400000)return 'Remove an older saved canvas first.';
            workspaceStorage.setItem(key,json);
            return 'Saved '+name+' in this chat on this device.';
          }
          if(!saved)return 'No saved canvas with that name in this chat.';
          if(load[1]==='forget'||load[1]==='remove'){
            workspaceStorage.setItem(key,JSON.stringify(rest));return 'Removed the local copy of '+name+'.';
          }
          const message=list.find(m=>m.id===saved.id),original=scoutVisuals.restore(message.visualPlan);
          const panels=scoutVisuals.restore({panels:saved.edits.map(({index,data})=>{
            const p=original[index];
            return {...p,...data,type:p.type,name:p.name,title:p.title};
          })});
          if(!panels)return 'These saved edits are unavailable.';
          const native=active.filter(k=>!visual(k));
          if(native.length+panels.length>limit)return 'Close another screen first to fit this canvas.';
          const issue=present({...message,id:crypto.randomUUID(),presentation:{panels}},()=>{},native);
          if(issue)return issue;
          for(const [i,v] of Array.from(visuals.values()).entries()){
            v.messageId=message.id;v.sourceIndex=saved.edits[i].index;
          }
          return 'Restored '+name+'.';
        }catch{return 'The local canvas is unavailable.';}
      }
      // A bookmark stores numeric control positions only. Reopen through the
      // conversation's existing authorized history, never from a cached plan.
      if(/^(?:bookmark (?:this|the) canvas|(?:restore|reopen|load|show) (?:my |the )?bookmarked canvas|(?:remove|forget|clear) (?:my |the )?canvas bookmark)$/.test(cmd)){
        const list=history();
        const key='synchronous.scoutCanvasBookmarks';
        try{
          const entries=JSON.parse(workspaceStorage.getItem(key)||'[]');
          const saved=entries.find(entry=>list.some(m=>m.id===entry.id));
          const remaining=entries.filter(entry=>!list.some(m=>m.id===entry.id)).slice(0,49);
          if(cmd.startsWith('bookmark')){
            const source=visuals.get(displayed.find(k=>visuals.get(k)?.visual.type==='canvas'));
            const current=[...visuals.values()].filter(v=>v.messageId===source?.messageId);
            const result=list.find(r=>r.id===current[0]?.messageId);
            if(!result || !displayed.some(k=>visuals.get(k)?.visual.type==='canvas'))return 'Open an adjustable canvas first.';
            const values=result.visualPlan.panels.map((p,i)=>current.find(v=>v.sourceIndex===i)?.session?.model?.values || p.inputs?.map(f=>f.value)||null);
            workspaceStorage.setItem(key,JSON.stringify([{id:result.id,values},...remaining]));
            return 'Bookmarked this canvas and its controls for this chat on this device.';
          }
          if(!saved)return 'No canvas bookmark in this chat.';
          if(/^(remove|forget|clear)/.test(cmd)){
            workspaceStorage.setItem(key,JSON.stringify(remaining));return 'Removed the canvas bookmark.';
          }
          const result=list.find(m=>m.id===saved.id);
          const panels=scoutVisuals.restore(result.visualPlan);
          if(!panels)return 'The saved canvas is unavailable.';
          for(const [i,p] of panels.entries()){
            if(p.type!=='canvas')continue;
            const values=saved.values[i];
            if(!Array.isArray(values) || values.length!==p.inputs.length)return 'The canvas controls changed.';
            const updated=scoutCanvas.panel({...p,inputs:p.inputs.map((f,j)=>({...f,value:values[j]}))},p);
            if(!updated)return 'The canvas controls changed.';
            panels[i]=updated;
          }
          const issue=present({...result,id:crypto.randomUUID(),presentation:{panels}},()=>{});
          if(!issue)for(const v of visuals.values())v.messageId=result.id;
          return issue||'Restored the bookmarked canvas.';
        }catch{return 'The canvas bookmark is unavailable on this device.';}
      }
      const saved=/^(?:(?:please|can you|could you|can u|would you) )*(?:(?:go |take me )?back to|show|bring back|reopen|restore|return to|load|pull up)(?: me)? (?:(?:my|the|our) )?(last|previous|latest|prior|earlier|first) (?:visuals?|canvas|explanation|lesson|simulation|diagram|generated (?:views?|screens?)|visual layout)(?: again)?$/.exec(cmd);
      const visible=displayed.map(k=>visuals.get(k)).filter(Boolean);
      if(saved){
        const list=history();
        const current=list.findIndex(m=>m.id===visible[0]?.messageId);
        const index=saved[1]==='first'?list.length-1:/previous|prior|earlier/.test(saved[1])?current+1:0;
        const result=list[index],panels=scoutVisuals.restore(result?.visualPlan);
        if(!panels)return 'I couldn’t find that visual in this chat.';
        const restoreLayout=cmd.includes('visual layout') && Array.isArray(result.visualLayout);
        const layout=restoreLayout?unique(result.visualLayout.filter(v=>choices.includes(v))).slice(0,limit-1):undefined;
        const issue=present({...result,presentation:{panels}},()=>{},layout);
        return issue || 'Showing '+panels.slice(0,active.filter(visual).length).map(p=>p.name).join(', ')+'.';
      }
      if(!visible.length)return;
      const controls=displayed.filter(visual).map(k=>frames.get(k)?.contentDocument?.querySelector('.scout-visual')).filter(Boolean);
      const calculators=controls.map(c=>c.scoutCalculator).filter(Boolean);
      const before=calculators.map(c=>Array.from(c.model.values));
      const answer=scoutCanvas.adjust(cmd,calculators,canvasHistory);
      if(answer!==undefined){
        if(answer)return answer;
        const changed=controls.filter(c=>{
          const calc=c.scoutCalculator;
          return calc && calc.model.values.some((v,i)=>before[calculators.indexOf(calc)][i]!==v);
        });
        // Keep the same two-metric caption as a direct slider movement.
        return changed.at(-1)?.scoutContext().metrics.slice(0,2)
          .map(m=>m.label+' '+(m.display || 'unavailable')).join(' · ') || '';
      }
      const interactions=new Map();
      for(const c of controls){
        const action=c.scoutCommand?.(cmd,spoken);
        if(action)interactions.set(action.control || c.scoutModel || c,action);
      }
      if(interactions.size>1)return 'Expand the pane you want to control first.';
      if(interactions.size===1)return interactions.values().next().value();
      const rotate=/^(?:please )?(?:rotate|turn) (?:the )?(?:3d )?(model|globe|map) (left|right|up|down)$/.exec(cmd);
      const zoom=/^(?:please )?(zoom in|zoom out|reset)(?: on)? (?:the )?(?:3d )?(model|globe|map)$/.exec(cmd);
      const center=/^(?:please )?(?:center|centre|focus) (?:the )?(?:globe|map) on (.+)$/.exec(cmd);
      if(rotate || zoom || center){
        const target=(rotate?.[1] || zoom?.[2])==='model'?'model':'map';
        const matches=controls.filter(c=>c.scoutOrbit && c.dataset.spatial===target);
        if(matches.length>1)return 'Which '+target+' should I move?';
        if(matches.length===1){
          const key=rotate?'Arrow'+rotate[2][0].toUpperCase()+rotate[2].slice(1):zoom?
            ({'zoom in':'+','zoom out':'-',reset:'Home'})[zoom[1]]:'center';
          if(matches[0].scoutOrbit(key,center?.[1]))return '';
        }
        return;
      }
      const timelines=[...new Set(controls.map(c=>c.scoutTimeline).filter(Boolean))];
      const timeline=timelines.length===1 && timelines[0];
      if(timeline && /^(?:please )?(?:play|pause|resume|restart|reset|replay)(?: the)? (?:simulation|animation|motion|drop)$/.test(cmd)){
        if(/\b(?:restart|reset|replay)\b/.test(cmd))timeline.seek(0);
        if(/\bpause\b/.test(cmd))timeline.stop();
        else if(!/\breset\b/.test(cmd) && !timeline.running)timeline.play();
        return '';
      }
      const seek=/^(?:please )?(?:jump to|go to|show|pause at|scrub to|(?:set|move|take) (?:that |this |the )?(?:same )?(?:time|simulation|animation|time slider) (?:back )?to) (\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)(?:(?:[.,] | and )(?:what is|what's|tell me|show me) (?:the )?height(?: above (?:the )?ground)?(?: now)?(?:\? keep the graph visible)?)?$/.exec(cmd);
      if(timeline && seek){
        if(+seek[1]>timeline.duration)return 'That time is past the end of the simulation.';
        const fall=visible.find(v=>v.clock===timeline)?.visual.fall;
        if(!fall && /height/.test(cmd))return;
        timeline.seek(+seek[1]);
        const height=fall && Number(Math.max(0,fall.h-fall.g*timeline.time**2/2).toPrecision(6));
        return 'At '+seek[1]+(+seek[1]===1?' second':' seconds')+(fall?', the height is '+height+' m.':'.');
      }
      const point=/^(?:please )?(?:highlight|select|focus on|inspect|jump to|show me|show|compare at|go to)(?: the)?(?: point (?:at|for)| year| value (?:at|for))? (-?\d+(?:\.\d+)?|first|last|next|previous)(?: (?:on (?:the )?(?:graph|chart|plot)|point|observation|year))?$/.exec(cmd);
      const linked=visible.filter(d=>d.channel);
      if(!linked.length || !point || (displayed.length!==visible.length && !/\b(?:point|observation|graph|chart|plot|year)\b/.test(cmd)))return;
      const matches=linked.filter(d=>!Number.isFinite(+point[1]) || d.channel.values.includes(+point[1]));
      if(!matches.length)return 'That value isn’t in the displayed data.';
      if(new Set(matches.map(d=>d.channel.axis.toLowerCase())).size>1)return 'Which graph should I use?';
      const {channel,visual:p}=matches[0],v=channel.values;
      const cur=v.includes(channel.x)?v.indexOf(channel.x):Math.floor(v.length/2);
      const x=({first:v[0],last:v.at(-1),next:v[cur+1],previous:v[cur-1]})[point[1]] ?? Number(point[1]);
      if(!channel.select(x))return 'There are no more points in that direction.';
      const row=(p.points || p.rows)[v.indexOf(x)];
      const labels=p.columns || [p.x,p.y];
      return row.map((n,i)=>labels[i]+' '+n).join(', ')+'.';
    }
    const transition=(cmd,calculators)=>scoutCanvas.adjust(cmd,calculators,canvasHistory,true);
    function chart(name){
      const item=visuals.get(name);
      if(!item?.channel || !displayed.includes(name))return;
      const {visual:p,channel}=item;
      return {channel,columns:p.columns || [p.x,p.y],rows:p.points || p.rows,unit:p.unit};
    }
    return {transition,chart,visualContext,replay,back,clear,apply,present,ensureMail,suspend,resume,reveal,resize,exitFile,restoreFile,label,
      get active(){return active.slice();},get displayed(){return suspended?[]:displayed.slice();},
      get suspended(){return suspended;},frame:name=>frames.get(name),get mail(){return frames.get('Mail');},
      visible:name=>!suspended && displayed.includes(name),get open(){return active.length>0;},
      parse:(text,focus)=>{
        // Only treat a generated heading as a target in a layout command.
        // It is a label, never a route or an instruction.
        const cmd=/^(?:please )?(remove|close|hide|show only|keep only|focus on|just show|only show|bring back|add|reopen|restore) (?:the )?(.+?)(?: (?:pane|view|screen))?[.?!]*$/i.exec(text.trim());
        if(cmd){
          const matches=[...visuals.keys()].filter(v=>label(v).toLowerCase()===cmd[2].toLowerCase());
          if(matches.length===1 && /^(bring back|add|reopen|restore)$/i.test(cmd[1]))
            return {views:unique([...active,...matches])};
          if(matches.length===1 && !active.includes(matches[0]) && !destinations.has(cmd[2].toLowerCase()) &&
             /^(?:show only|keep only|focus on|just show|only show)$/i.test(cmd[1]))return {views:matches};
        }
        return plan(text,active,recent,previous,{shown:displayed,stacked:surface.classList.contains('stacked'),focus,visuals});
      }};
  }
  return {plan,create,review,names:names.slice(),choices:choices.slice(),identify:word=>destinations.get(word.toLowerCase()),
    params:name=>choices.includes(name)?{...(pages[name] || extras[name])}:null};
})();

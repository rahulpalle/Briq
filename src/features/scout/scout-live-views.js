// Fullscreen only. The layout contains route keys, never model-provided URLs,
// HTML, message text or commands to run inside another workspace.
const scoutLiveViews=(()=>{
  const pages={
    Mail:{view:'Email'},CRM:{view:'CRM',crmKind:'person'},Calendar:{view:'Calendar',calendar:'listWeek'},
    Tasks:{view:'Tasks'},Meetings:{view:'Meetings'},Notes:{view:'Notes'},Messages:{view:'Messages'},
    Docs:{view:'Docs'},Sheets:{view:'Sheets'},Slides:{view:'Slides'},Files:{view:'Folders'}
  };
  const names=Object.keys(pages),limit=4;
  const aliases={inbox:'Mail',email:'Mail',emails:'Mail',mailbox:'Mail',agenda:'Calendar',schedule:'Calendar',
    contacts:'CRM',people:'CRM',task:'Tasks','to do list':'Tasks','to-do list':'Tasks',documents:'Docs',
    spreadsheets:'Sheets',presentations:'Slides',folders:'Files',meeting:'Meetings',note:'Notes'};
  const numbers=['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
  const ordinal=['first','second','third','fourth'];
  const unique=list=>[...new Set(list)];
  const capacity='Up to four views fit at once. Which view should I replace?';
  function plan(input,active=[],recent=[],previous=[]){
    let text=input.toLowerCase().trim().replace(/[.?!]+$/,'').replace(/[, ]+please$/,'')
      .replace(/^(?:(?:hey[ ,]+)?scout[ ,]+|please |(?:can|would|could|will) (?:you|u) )+/,'')
      .replace(/\be-mail/g,'email').replace(/\bsplit[- ]screen\b/g,'side by side')
      .replace(/\s+/g,' ').replace(/ for me$/,'')
      .replace(/^(?:go |switch |change |move )?from (?:\d+|one|two|three|four)(?: views?| screens?)? to /,'switch to ')
      .replace(/^(?:open|add|bring up|show) (?:me )?(?:a |the )?(?:new|another|second|third|fourth) (?:screen|view|pane) (?:for|with|showing) /,'add ')
      .replace(/^(?:put|place) (.+?) (?:next to|beside) (.+)$/,'show $2 and $1')
      .replace(/^switch from (.+) to (.+)$/,'replace $1 with $2').trim();
    const result=(keys,extra={})=>{
      const views=unique(keys);
      return views.length>limit?{notice:capacity}:{views,...extra};
    };
    const label=token=>{
      const word=token.trim().replace(/^(?:(?:my|the|a|an|our|all|your|recent|latest|today'?s|new) )+/,'')
        .replace(/ (?:view|screen|pane|page|tab|window)s?$/,'');
      const index=ordinal.indexOf(word);
      const slot=/^(?:(?:view|screen|pane|window) )?([1-4]|one|two|three|four)$/.exec(word);
      if(index!==-1)return active[index];
      if(slot)return active[(Number(slot[1])||numbers.indexOf(slot[1]))-1];
      if(word==='last')return active.at(-1);
      return names.find(n=>n.toLowerCase()===word) || (Object.hasOwn(aliases,word)?aliases[word]:undefined);
    };
    const list=source=>{
      const parts=source.replace(/, (?:and|plus) /g,',').split(/\s*(?:,|&|\+|\/)\s*| (?:and|plus|with|alongside|next to|beside|as well as|together with|against|versus|vs\.?) /);
      const items=parts.map(p=>label(p.replace(/^(?:show|open|add|check|my) /,'')));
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
      return result(unique([...active,...recent,...names]).slice(0,count));
    }
    if(/^(?:max it out|show all four|show all 4|show everything together|show all views)$/.test(text))
      return result(unique([...active,...recent,...names]).slice(0,limit));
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
    const alongside=/ (?:alongside|next to|beside|with) (?:it|this|that|the others?|the current (?:view|screen))$| (?:too|also|as well|in (?:a|another) (?:new |second |third |fourth )?(?:view|screen|pane))$/.test(text);
    text=text.replace(/ (?:alongside|next to|beside|with) (?:it|this|that|the others?|the current (?:view|screen))$| (?:too|also|as well|in (?:a|another) (?:new |second |third |fourth )?(?:view|screen|pane))$/,'')
      .replace(/^(?:show (?:me )?)?(?:a )?(?:side by side|multi[- ]?view) (?:of |with )?/,'')
      .replace(/ (?:side by side|together|at (?:the )?same time|in (?:a )?multi[- ]?view|all at once|at once)$/,'');
    const match=/^(close (?:everything|all|all views) (?:but|except)|show (?:me )?(?:just|only)|keep only|go back to|back to|switch to|return to|focus on|zoom in on|full ?screen|expand|only|just|keep|close|hide|dismiss|remove|drop|take away|add|also (?:open|show|bring up)|include|bring back|show(?: me)?|open|pull up|bring up|view|go to|take me to|compare|check|look at|review|go over|walk me through|go through) (.+)$/.exec(text);
    const verb=match?.[1]||'';
    const subject=match?.[2]||text;
    const only=/ (?:only|alone|by itself|full ?screen)$/.test(subject);
    const keys=list(subject.replace(/ (?:only|alone|by itself|full ?screen)$/,''));
    if(!keys){
      // A comparison can contain dates, names and qualifiers. Identify the
      // relevant pages only for explicit comparisons, leave reasoning to Scout.
      if(!/^(?:compare|cross[- ]check|check|review|go over|walk me through|show me how) /.test(text) ||
         /\b(?:instead|except|without|not|don't|never|send|write|draft|delete|save)\b/.test(text))return null;
      const mentions=text.match(/\b(?:mail|inbox|emails?|crm|calendar|agenda|schedule|tasks|meetings|notes|docs|sheets|slides|files)\b/g)||[];
      const targets=unique(mentions.map(label));
      return targets.length>1 && /\b(?:and|with|against|versus|vs|alongside|between|to)\b/.test(text)?
        result(targets,{review:true}):null;
    }
    if(['close','hide','dismiss','remove','drop','take away'].includes(verb)){
      if(!active.length)return null;
      return result(active.filter(p=>!keys.includes(p)),{drop:keys});
    }
    if(alongside||/^(add|also |include|bring back)/.test(verb))return result([...active,...keys]);
    if(!verb && keys.length===1 && !only)return null;
    if(/^(?:open|show|show me)$/.test(verb) && /^(?:the )?(?:first|second|third|fourth|last|\d+)$/.test(subject))return null;
    // Single Mail requests belong to the richer mail navigator (folders,
    // filters, reading and drafting). An explicit focus request isolates it.
    if(keys.length===1 && active.length>1 && /^(show|show me|open)$/.test(verb) && /^(my |the )?mail$/.test(subject))return result(keys);
    if(keys.length===1 && keys[0]==='Mail' && !only &&
       !/^(?:only|just|keep|show (?:me )?(?:just|only)|close |switch to|focus on|expand|full|zoom|back to|go back to|return to)/.test(verb))return null;
    return result(keys,{review:/^(compare|review|go over|walk me through|go through|check)$/.test(verb)});
  }

  function create({dialog,surface,stage,pointer,closeButton,signal,change,interact,discarded}){
    const frames=new Map();
    let active=[],recent=[],previous=[],displayed=[],promoted;
    const header=dialog.querySelector('header');
    const options=dialog.querySelector('.voice-options');
    const modes=dialog.querySelector('#voice-views');
    const switcher=document.createElement('button');
    switcher.textContent='Manage views';
    switcher.setAttribute('aria-controls','live-picker');
    const panel=document.createElement('section');
    panel.id=panel.className='live-picker';
    panel.ariaLabel='Workspace views';
    panel.hidden=true;
    function toggle(open){
      panel.hidden=!open;
      switcher.setAttribute('aria-expanded',String(open));
      if(!open)return;
      panel.replaceChildren();
      const row=(label,action,icon)=>{
        const button=document.createElement('button');
        button.type='button';
        button.textContent=label;
        if(icon)button.prepend(outlineIcon(icon));
        button.onclick=()=>{toggle(false);options.focus();change(action);};
        return button;
      };
      for(const name of [...active,...names.filter(p=>!active.includes(p))]){
        const group=document.createElement('div');
        const selected=active.includes(name);
        const main=row(name,{views:selected?[name,...active.filter(p=>p!==name)]:[name]});
        main.title=selected?'Move '+name+' first':'Show only '+name;
        main.setAttribute('aria-pressed',String(displayed.includes(name)));
        const action=selected?{views:active.filter(p=>p!==name),drop:[name]}:{views:[...active,name]};
        const control=row('',action,selected?'close':'plus');
        control.ariaLabel=control.title=(selected?'Remove ':'Add ')+name;
        control.disabled=!selected && active.length>=limit;
        group.append(main,control);
        panel.append(group);
      }
      if(active.length>1)panel.append(row('Only '+active[0],{views:[active[0]]}));
      if(previous.length)panel.append(row('Previous layout',{views:previous}));
      panel.querySelector('button')?.focus();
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
      if(!active.length || surface.hidden)return;
      const w=surface.clientWidth,h=surface.clientHeight;
      // Never scale a page down. On narrow displays show a subset, keeping
      // every other page in the picker, with its document still mounted.
      const columns=w>=760?2:1;
      const rows=h>=460?2:1;
      const capacity=columns*rows;
      displayed=active.slice(0,capacity);
      if(active.length<=capacity)promoted=null;
      if(active.length>capacity && promoted && !displayed.includes(promoted))displayed[capacity-1]=promoted;
      surface.dataset.count=displayed.length;
      surface.classList.toggle('stacked',columns===1);
      for(const [name,f] of frames){
        const slot=displayed.indexOf(name);
        f.hidden=slot<0;
        f.inert=slot<0;
        f.style.order=String(slot);
        f.dataset.slot=String(slot+1);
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
      const params={...pages[name]};
      if(name==='Mail'){
        frame.dataset.scoutMail='';
        Object.assign(params,{mailFolder:initial?.folder || 'inbox',mailAccount:initial?.provider || '',mailConnection:initial?.connectionId || ''});
      }
      frame.addEventListener('load',()=>{
        if(frames.get(name)!==frame || !frame.contentDocument)return;
        const doc=frame.contentDocument,win=frame.contentWindow;
        win.synchronousTheme?.follow(window.synchronousTheme.preference,true);
        for(const type of ['pointerdown','keydown','wheel','touchstart']){
          doc.addEventListener(type,()=>{toggle(false);interact(name);},{capture:true,passive:true});
        }
        win.installScoutPane?.(name);
      });
      frame.src=workspaceRoute.hrefFromParams(params);
      frames.set(name,frame);
      surface.insertBefore(frame,pointer);
    }
    function protectedPage(frame){
      const doc=frame.contentDocument;
      return doc?.querySelector('dialog[open],.mail-inline-compose:not([hidden]) form,[contenteditable=true]:focus') ||
        doc?.activeElement?.matches('input:not([type=search]),textarea');
    }
    function remove(key){
      frames.get(key)?.remove();
      frames.delete(key);
      discarded(key);
    }
    function clear(discard){
      toggle(false);
      size.disconnect();
      surface.hidden=true;
      closeButton.remove();switcher.remove();panel.remove();
      dialog.removeAttribute('data-live-mail');
      for(const [key,f] of frames)if(discard || !protectedPage(f))remove(key);
      if(!frames.size)surface.remove();
      if(discard){recent=[];previous=[];}
      else if(active.length)previous=active;
      active=[];displayed=[];
    }
    function apply({views,drop=[],notice},initial){
      if(!panel.hidden)toggle(false);
      if(notice)return notice;
      if(views.length>limit || !views.every(v=>names.includes(v)) || new Set(views).size!==views.length)return capacity;
      if(!views.length){clear(false);return '';}
      // Reject the whole change before evicting anything if it would destroy
      // a dialog or editor. A hidden editor uses one of the four frame slots.
      const needed=views.filter(p=>!frames.has(p));
      const removable=[...frames.keys()].filter(p=>!views.includes(p)&&!protectedPage(frames.get(p)));
      const count=frames.size+needed.length-limit;
      if(count>removable.length)return 'Finish the open editor before replacing that view.';
      for(const key of removable)if(drop.includes(key)||frames.size+needed.length>limit)remove(key);
      if(active.length && active.join()!==views.join())previous=active;
      const added=views.filter(p=>!active.includes(p));
      promoted=added.length===1 && active.every(p=>views.includes(p)) ? added[0] : null;
      active=views;
      recent=unique([...active,...recent]);
      surface.hidden=false;
      if(!surface.isConnected){surface.append(pointer);stage.prepend(surface);}
      if(!switcher.isConnected){
        modes.prepend(switcher);
        dialog.querySelector('.voice-view').append(panel);
        header.append(closeButton);
      }
      closeButton.ariaLabel=closeButton.title=active.length===1?'Close '+active[0]:'Close all views';
      surface.ariaLabel=views.join(', ');
      dialog.dataset.liveMail='';
      for(const name of needed)mount(name,initial);
      resize();
      size.observe(surface);
      return '';
    }
    function ensureMail(initial){
      if(displayed.includes('Mail'))return '';
      if(active.includes('Mail'))return apply({views:['Mail',...active.filter(p=>p!=='Mail')]});
      if(active.length===limit)return capacity;
      return apply({views:initial?.kind==='folder'?['Mail']:['Mail',...active]},initial);
    }
    return {clear,apply,ensureMail,get mail(){return frames.get('Mail');},
      visible:name=>displayed.includes(name),get open(){return active.length>0;},
      parse:text=>plan(text,active,recent,previous)};
  }
  return {plan,create};
})();

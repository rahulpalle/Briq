// One timeline per turn. Only display public tool activity, never model reasoning,
// tool payloads or a prediction of what the next step might be.
const scoutTimeline=(()=>{
  const short=(s,n=220)=>typeof s==='string'?s.replace(/\s+/g,' ').trim().slice(0,n):'';
  const transient=/^(?:Thinking(?: locally)?|Working|Reconnecting|Preparing your answer)$/;
  const elapsed=ms=>{
    const t=Math.floor(Math.max(0,ms)/1000);
    return t?(t>=60?Math.floor(t/60)+'m ':'')+t%60+'s':'<1s';
  };
  function sources(items){
    const seen=new Map();
    for(const item of Array.isArray(items)?items:[]){
      if(typeof item?.url!=='string'||item.url.length>2048)continue;
      try{
        const url=new URL(item.url);
        if(!/^https?:$/.test(url.protocol)||url.username||url.password)continue;
        // Count pages once, but keep the original deep link for navigation.
        const href=url.href;
        url.hash='';
        const domain=url.hostname.replace(/^www\./,'');
        const previous=seen.get(url.href);
        const title=short(item.title||item.name)||domain;
        if(!previous)seen.set(url.href,{url:href,domain,title});
        else if(previous.title===domain)previous.title=title;
        if(seen.size>=40)break;
      }catch{ /* Unsupported URL. */ }
    }
    return [...seen.values()];
  }
  function trace(request){
    return request.timeline??={started:Date.now(),steps:[],sources:[]};
  }
  // A turn can revisit a file between several checks. Keep one row per
  // activity, including in older chats, without hiding distinct evidence.
  function distinctSteps(steps,current){
    const rows=new Map();
    for(const step of steps){
      const label=short(step.label).replace(/^Reading /,'Read ').replace(/^Using /,'Used ')
        .replace(/^Checking /,'Checked ').replace(/^Searching /,'Searched ').replace(/^Reviewing /,'Reviewed ');
      const queries=Array.isArray(step.queries)?step.queries.slice(0,12).map(q=>short(q,400)):[];
      const key=JSON.stringify([label,short(step.detail),queries,step.status==='failed']);
      // A live repeat replaces its previous entry and stays at the end.
      if(step===current)rows.delete(key);
      rows.set(key,step);
    }
    return [...rows.values()];
  }
  function start(request,label,{query,detail,source}={}){
    if(!label||request.run)return;
    const work=trace(request);
    label=short(label);
    const prior=work.steps.at(-1);
    if(prior?.label==='Reading web results'&&prior.status==null&&label!==prior.label)finish(request,'Reviewed web results');
    if(prior?.label===label && !prior.status){
      if(query)addQuery(prior,query);
      if(detail)prior.detail=short(detail);
      if(source)prior.source=source;
      return;
    }
    if(prior && transient.test(prior.label))work.steps.pop();
    const step={label};
    if(detail)step.detail=short(detail);
    if(source)step.source=source;
    if(query)addQuery(step,query);
    work.steps.push(step);
    if(work.steps.length>24)work.steps=distinctSteps(work.steps,step).slice(-24);
  }
  function addQuery(step,value){
    const query=short(value,400);
    const queries=step.queries??=[];
    if(query&&!queries.includes(query)&&queries.length<12)queries.push(query);
  }
  function finish(request,result,failed=false){
    // A plan owns its own activity. Only attach public tool labels to the
    // step in progress. A label alone never advances the plan.
    if(request.run){
      const run=request.run;
      const label=short(result);
      if(run.review||!run.plan?.remaining?.length||!label||transient.test(label))return;
      const details=(run.stepDetails??=[])[run.done.length]??=[];
      const value=failed?label+' · Unsuccessful':label;
      if(details.length<12&&!details.includes(value))details.push(value);
      return;
    }
    const step=request.timeline?.steps.at(-1);
    if(!step||step.status)return;
    step.status=failed?'failed':'done';
    if(result)step.label=short(result);
  }
  function cite(request,items){
    if(request.run||!items?.length)return;
    const work=trace(request);
    work.sources=sources([...work.sources,...items]);
  }
  function snapshot(request,items){
    if(request.run)return;
    cite(request,items);
    const work=request.timeline;
    if(!work)return;
    const steps=distinctSteps(work.steps.filter(step=>!transient.test(step.label)));
    const ms=Math.max(0,Date.now()-work.started);
    if(!steps.length&&!work.sources.length&&ms<3000)return;
    return {ms,steps:steps.map(step=>({...step,queries:step.queries?.slice()})),
      sources:work.sources.map(({url,title})=>({url,title}))};
  }

  // Icons stay local. Drawing a source chip must never contact that domain.
  const paths={
    up:'<path d="m5 15 7-7 7 7"/>',
    book:'<path d="M12 6v15c-2-2-5.5-3-10-3V3c4.5 0 8 1 10 3Zm0 0c2-2 5.5-3 10-3v15c-4.5 0-8 1-10 3"/>',
    file:'<path d="M13 2H5v20h14V8l-6-6v6h6M8 13h8M8 17h6"/>',
    image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m3 18 5-5 4 4 4-5 5 5"/>',
    math:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M8 7h8M8 12h.3m3.7 0h.3m3.7 0h.3M8 16.5h.3m3.7 0h.3m3.7 0h.3"/>',
    code:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m6 9 3 3-3 3m6 0h5"/>',
    compare:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M6 9h3m6 0h3M6 13h3m6 0h3"/>',
    price:'<path d="M3 4a1 1 0 0 1 1-1h8l9 9a1.5 1.5 0 0 1 0 2l-7 7a1.5 1.5 0 0 1-2 0l-9-9Z"/><circle cx="8" cy="8" r="1.25"/>',
    work:'<path d="M4 6h16M4 12h10M4 18h13"/>',
    search:'<circle cx="10.4" cy="10.4" r="6.9"/><path d="m15.5 15.5 5 5"/>',
    ms:'<g stroke="none"><path fill="#f35325" d="M0 0h10v10H0z"/><path fill="#81bc06" d="M11 0h10v10H11z"/><path fill="#05a6f0" d="M0 11h10v10H0z"/><path fill="#ffba08" d="M11 11h10v10H11z"/></g>',
    g:'<g stroke="none"><path fill="#4285f4" d="M23.5 12.3c0-.85-.08-1.68-.23-2.43H12v4.6h6.45a5.51 5.51 0 0 1-2.39 3.61v3h3.87c2.3-2.1 3.57-5.19 3.57-8.78Z"/><path fill="#34a853" d="M12 24c3.2 0 5.98-1.08 7.93-2.92l-3.87-3a7.21 7.21 0 0 1-10.88-3.8H1.17v3.1A12 12 0 0 0 12 24Z"/><path fill="#fbbc05" d="M5.18 14.28a7.33 7.33 0 0 1 0-4.56V6.6H1.17a12 12 0 0 0 0 10.78z"/><path fill="#ea4335" d="M12 4.76c1.8 0 3.42.63 4.71 1.85l3.51-3.49A11.84 11.84 0 0 0 1.17 6.6l4.01 3.12A7.17 7.17 0 0 1 12 4.76Z"/></g>',
  };
  function node(tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text)el.textContent=text;
    return el;
  }
  function icon(name){
    const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
    el.setAttribute('viewBox',name==='ms'?'0 0 21 21':'0 0 24 24');
    el.setAttribute('aria-hidden','true');
    el.classList.add('st-'+name);
    el.innerHTML=paths[name]; // Static paths above only.
    return el;
  }
  // Match complete host labels so, for example, nvidia.com.example never
  // inherits the NVIDIA mark. Only use local assets, even for saved chats.
  function mark(domain){
    const host=domain.replace(/\.$/,'').toLowerCase();
    const initial=()=>{
      const fallback=node('span','st-initial');
      fallback.setAttribute('aria-hidden','true');
      fallback.dataset.initial=host.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase()||'·';
      return fallback;
    };
    const parts=host.split('.');
    while(parts.length>=2){
      const key=parts.join('.');
      const src=(typeof scoutSourceIcons!=='undefined'&&scoutSourceIcons[key])||
        (typeof workspaceAppIcons!=='undefined'&&workspaceAppIcons[key]);
      if(typeof src==='string'&&src.startsWith('data:image/')){
        const img=node('img');
        img.alt='';
        img.dataset.site=key;
        img.onerror=()=>img.replaceWith(initial());
        img.src=src;
        return img;
      }
      parts.shift();
    }
    if(/(^|\.)microsoft\.com$/.test(host))return icon('ms');
    if(/(^|\.)google\.com$/.test(host))return icon('g');
    return initial();
  }
  function chips(links){
    const row=node('div','st-sources');
    for(const {url,title,domain} of links){
      const a=node('a','st-source');
      a.href=url;
      a.target='_blank';
      a.rel='noopener noreferrer';
      a.title=title;
      a.setAttribute('aria-label',domain+' · '+title);
      a.dataset.interactive='';
      const repeated=links.some(item=>item.domain===domain&&item.url!==url);
      const name=repeated&&title!==domain?domain+' · '+title:domain;
      a.append(mark(domain),node('span','',name));
      row.append(a);
    }
    return row;
  }
  function marks(links,limit){
    const group=node('span','st-icons');
    const shown=new Set();
    for(const domain of new Set(links.map(link=>link.domain))){
      const image=mark(domain);
      const key=image.dataset.site||image.dataset.initial||image.getAttribute('class');
      if(shown.has(key))continue;
      group.append(image);
      shown.add(key);
      if(group.childElementCount===limit)break;
    }
    return group;
  }
  function glyph(label){
    if(/calculat|equation|arithmetic|\bmath\b/i.test(label))return 'math';
    if(/screenshot|image|photo|\.(png|jpe?g|gif|webp|heic)\b/i.test(label))return 'image';
    if(/code|script|test|json|command|\.(js|ts|py)\b/i.test(label))return 'code';
    if(/search|lookup/i.test(label))return 'search';
    if(/page|site|source|citation|web|review/i.test(label))return 'book';
    if(/file|document|read|sheet|draft|using|used/i.test(label))return 'file';
    return 'work';
  }
  // Live plans and reopened history share one row. Only steps with real
  // additional activity get a disclosure, never a placeholder or a count.
  function planStep(text,state,details){
    const row=node('li',state);
    const items=Array.isArray(details)?[...new Set(details.map(item=>short(item)).filter(item=>
      item&&!transient.test(item)&&item.toLowerCase()!==short(text).toLowerCase()))]:[];
    const line=node(items.length?'summary':'div','scout-run-step');
    const mark=node('span','scout-run-indicator');
    mark.setAttribute('aria-hidden','true');
    if(state==='current'){
      row.setAttribute('aria-current','step');
      mark.append(node('span','scout-run-spinner'));
    }else if(state==='complete'){
      const kind=/\bcompar(?:e|ing|ison)\b/i.test(text)?'compare':
        /\bpric(?:e|es|ing)\b/i.test(text)?'price':
        /\bsummar|report|brief/i.test(text)?'file':glyph(text);
      mark.append(icon(kind));
    }
    line.append(mark,node('span','scout-run-label',text));
    if(items.length){
      line.append(icon('up'));
      const more=node('details','scout-run-more');
      more.append(line);
      for(const item of items)more.append(node('div','scout-run-detail',item));
      row.append(more);
    }else row.append(line);
    return row;
  }
  // Keep search syntax inside the action, even before the first citation.
  // Only use a brief, plain subject verbatim. Never publish a generated
  // summary of the prompt, a reasoning event, or an unverified result.
  function searchName(label,queries,running){
    if(!/^(?:Searching|Searched) the web$/.test(label))return label;
    const topic=queries.find(q=>q.length<=48&&!/[:/"=(){}[\]<>?]|\b(?:OR|AND|site|filetype)\b/.test(q)
      && !/^(?:please|find|what|why|how|when|where|can|compare|look up|search|check)\b/i.test(q));
    return topic?(running?'Searching':'Searched')+' for '+topic:label;
  }
  let groupIndex=0;
  function disclosure(row,kind,content,previous,initial=false){
    const button=node('button','st-action st-'+kind);
    button.type='button';
    button.dataset.interactive='';
    button.append(...row.childNodes,icon('up'));
    content.id='scout-activity-'+(++groupIndex);
    button.setAttribute('aria-controls',content.id);
    function expand(on){
      content.hidden=!on;
      button.setAttribute('aria-expanded',String(on));
    }
    expand(previous?!!previous.querySelector('.st-'+kind+'[aria-expanded=true]'):initial);
    button.onclick=e=>{e.stopPropagation();expand(content.hidden);};
    row.append(button,content);
  }
  // Group repeated provider calls, but keep failures and different files
  // visible. This only changes presentation, never the saved evidence.
  function activities(visible,links,current,previous,complete){
    const body=node('div','st-list');
    const queries=new Set();
    const rows=[];
    let search,reading,opened=0,report='';
    for(const step of visible){
      const failed=step.status==='failed';
      const items=Array.isArray(step.queries)?step.queries.slice(0,12).map(q=>short(q,400)).filter(Boolean):[];
      if(!failed&&(items.length||/^(?:Searching|Searched) the web$/.test(step.label))){
        items.forEach(q=>queries.add(q));
        if(search)rows.splice(rows.indexOf(search),1);
        search=step;
      }
      if(!failed&&links.length&&/^(?:Reading|Reviewed) web results$/.test(step.label)){
        const count=short(step.detail).match(/^(\d+) pages? opened$/);
        if(count)opened=Math.max(opened,Number(count[1]));
        if(reading)rows.splice(rows.indexOf(reading),1);
        reading=step;
      }
      if(!failed&&/^\d+ cited domains? · /.test(step.label))report=step.label;
      rows.push(step);
    }
    // Sources that arrive with the answer are citations, not read receipts.
    if(links.length&&!reading){
      reading={label:links.length+(links.length===1?' source':' sources')};
      const next=rows.findIndex(s=>s===current||/^\d+ cited domains? · /.test(s.label));
      rows.splice(next<0?rows.length:next,0,reading);
    }
    const sites=[...new Set(links.map(item=>item.domain))];
    const domains=sites.length;
    const result=report.split(' · ')[1];
    const note=result==='matching figures'?'I found matching figures in the citations.':
      /^\d+ distinct dates?$/.test(result)?'I found '+result+' in the citations.':
      opened&&opened!==links.length?(opened===1?'':'I opened '+opened+' pages directly.'):
      domains>1&&links.length>domains?'I found '+links.length+' sources across '+domains+' sites.':
      domains>=3&&reading!==current&&opened===links.length&&sites[0].length+sites[1].length<45?
        'I found results from '+sites[0]+', '+sites[1]+' and '+(domains-2)+(domains===3?' other site.':' other sites.'):'';

    function rowFor(step){
      const running=step===current,failed=step.status==='failed';
      const row=node('div','st-step');
      const isSearch=step===search&&queries.size>0;
      let title=short(step.label);
      if(isSearch)title=searchName(title,[...queries],running);
      if(step===reading){
        if(running)title='Reading web results';
        else if(opened===links.length)title='Read '+opened+(opened===1?' source':' sources');
        else title='Found '+links.length+(links.length===1?' source':' sources');
      }
      const pin=node('span','st-pin '+(running?'st-spin':failed?'st-error':'st-action-icon'));
      pin.setAttribute('aria-hidden','true');
      if(failed)pin.textContent='!';
      else if(!running)pin.append(icon(step===reading?'book':isSearch?'search':glyph(title)));
      const text=node('span',running?'st-now':'st-text',title+(failed?' · Unsuccessful':''));
      if(running)text.setAttribute('aria-live','polite');
      row.append(pin,text);
      if(step===reading){
        const page=running&&links.find(link=>link.url===step.source);
        const stack=marks(page?[page,...links]:links,3);
        if(page)stack.classList.add('st-publisher');
        row.append(stack);
        const panel=node('div','st-pages');
        panel.append(chips(links));
        if(report)panel.append(node('span','st-sub',report));
        disclosure(row,'references',panel,previous,complete);
      }else if(isSearch){
        const list=node('div','st-queries');
        for(const q of queries)list.append(node('span','st-query',q));
        disclosure(row,'topic',list,previous);
      }
      if(step.detail&&step!==reading)row.append(node('span','st-sub',short(step.detail)));
      if(failed&&Array.isArray(step.queries)&&!queries.size){
        const list=node('div','st-queries');
        for(const q of step.queries.slice(0,12))if(short(q))list.append(node('span','st-query',short(q,400)));
        if(list.childElementCount)disclosure(row,'retry',list,previous);
      }
      return row;
    }
    for(const step of rows){
      if(report&&step.label===report&&step.status!=='failed'&&reading)continue;
      body.append(rowFor(step));
      if(step===reading&&note){
        const update=node('div','st-note',note);
        if(!report&&(!opened||opened===links.length))update.classList.add('st-site-summary');
        body.append(update);
      }
    }
    return body;
  }
  // One clock for all visible live turns, including reopened chats.
  const clocks=new Map();
  let interval;
  function tick(){
    for(const [label,started] of clocks){
      if(!label.isConnected){clocks.delete(label);continue;}
      const value=elapsed(Date.now()-started);
      if(label.textContent!==value)label.textContent=value;
    }
    if(!clocks.size){clearInterval(interval);interval=null;}
  }
  function render(host,work){
    if(!work){
      if(!host.firstChild)return;
      host.replaceChildren();
      delete host.scoutKey;
      delete host.dataset.timeline;
      return;
    }
    const live=Number.isFinite(work.started);
    const steps=(Array.isArray(work.steps)?work.steps:[]).filter(step=>short(step?.label)).slice(-24);
    const links=sources(work.sources);
    const completed=Array.isArray(work.completedSteps)?work.completedSteps.filter(step=>typeof step==='string'&&step.trim()):[];
    const key=JSON.stringify([work.started,work.ms,steps,links,work.failed,completed,work.stepDetails]);
    if(host.scoutKey===key&&host.firstChild)return;
    host.scoutKey=key;
    const old=host.querySelector(':scope > .st-track');
    const current=steps.at(-1);
    const active=live&&current&&!current.status;
    const details=old||node('details','st-track');
    const same=live&&details.scoutStart===work.started;
    if(!same)details.open=false;
    const previous=same&&details.open?old:null;
    const focused=previous?.contains(document.activeElement)?document.activeElement:null;
    const scroll=previous?.lastElementChild?.scrollTop||0;
    details.scoutStart=work.started;
    details.classList.toggle('st-live',live);
    const summary=details.querySelector('summary')||node('summary');
    summary.dataset.interactive='';
    const main=node('span','st-heading');
    const sourcesOnly=!live && !Number.isFinite(work.ms) && !steps.length && !completed.length && links.length>0;
    const name=live?(active&&!transient.test(current.label)?current.label:'Thinking'):
      sourcesOnly?'Sources':'Worked for '+elapsed(Number(work.ms)||0);
    const label=node('span','st-label',name);
    if(live){
      label.setAttribute('role','status');
      label.setAttribute('aria-atomic','true');
      if(host.classList.contains('scout-chat-work'))label.classList.add('assistant-progress');
    }
    main.append(label);
    if(live&&steps.some(step=>!transient.test(step.label))){
      const clock=node('span','st-clock',elapsed(Date.now()-work.started));
      clock.setAttribute('aria-hidden','true');
      clocks.set(clock,work.started);
      if(!interval)interval=setInterval(tick,500);
      main.append(clock);
    }
    const visible=distinctSteps(steps.filter(step=>!transient.test(step.label)),active?current:null);
    if(live&&visible.length&&active&&transient.test(current.label))visible.push(current);
    if(live&&active&&visible.length){
      label.replaceChildren(node('span','st-current',name),node('span','st-section','Working'));
    }
    const expandable=!!(visible.length||links.length||completed.length);
    if(expandable){
      main.append(icon('up'));
      summary.removeAttribute('tabindex');
      summary.removeAttribute('aria-disabled');
    }else{
      summary.tabIndex=-1;
      summary.setAttribute('aria-disabled','true');
    }
    summary.replaceChildren(main);
    summary.onclick=expandable?null:e=>e.preventDefault();
    const body=activities(visible,links,active?current:null,previous,!live);
    if(completed.length){
      const list=node('ul','st-completed-steps');
      list.setAttribute('role','list');
      list.setAttribute('aria-label','Completed steps');
      completed.forEach((text,i)=>list.append(planStep(text,'complete',work.stepDetails?.[i])));
      body.prepend(list);
    }
    if(!old){
      details.append(summary,body);
      host.replaceChildren(details);
    }else details.lastElementChild.replaceWith(body);
    if(scroll)body.scrollTop=scroll;
    if(focused&&focused!==summary){
      const target=focused.href?[...body.querySelectorAll('a')].find(a=>a.href===focused.href):
        [...body.querySelectorAll('button')].find(b=>b.className===focused.className);
      (target||summary).focus({preventScroll:true});
    }
    host.dataset.timeline=live?'live':'complete';
  }
  function view(work){
    const host=node('div','scout-worklog');
    render(host,work);
    return host;
  }
  return {trace,start,finish,cite,snapshot,render,view,sources,mark,planStep};
})();

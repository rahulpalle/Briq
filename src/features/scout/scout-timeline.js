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
      // A live repeat replaces its old checkmark and stays at the end.
      if(step===current)rows.delete(key);
      rows.set(key,step);
    }
    return [...rows.values()];
  }
  function start(request,label,{query,detail}={}){
    if(!label||request.run)return;
    const work=trace(request);
    label=short(label);
    const prior=work.steps.at(-1);
    if(prior?.label==='Reading web results'&&prior.status==null&&label!==prior.label)finish(request,'Reviewed web results');
    if(prior?.label===label && !prior.status){
      if(query)addQuery(prior,query);
      if(detail)prior.detail=short(detail);
      return;
    }
    if(prior && transient.test(prior.label))work.steps.pop();
    const step={label};
    if(detail)step.detail=short(detail);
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
    tick:'<circle cx="12" cy="12" r="10.2" stroke-width="1.55"/><path d="m7.6 12.2 2.9 3 5.9-6.15" stroke-width="1.9"/>',
    search:'<circle cx="10.4" cy="10.4" r="6.9"/><path d="m15.5 15.5 5 5"/>',
    ms:'<g stroke="none"><path fill="#f35325" d="M0 0h10v10H0z"/><path fill="#81bc06" d="M11 0h10v10H11z"/><path fill="#05a6f0" d="M0 11h10v10H0z"/><path fill="#ffba08" d="M11 11h10v10H11z"/></g>',
    g:'<g stroke="none"><path fill="#4285f4" d="M23.5 12.3c0-.85-.08-1.68-.23-2.43H12v4.6h6.45a5.51 5.51 0 0 1-2.39 3.61v3h3.87c2.3-2.1 3.57-5.19 3.57-8.78Z"/><path fill="#34a853" d="M12 24c3.2 0 5.98-1.08 7.93-2.92l-3.87-3a7.21 7.21 0 0 1-10.88-3.8H1.17v3.1A12 12 0 0 0 12 24Z"/><path fill="#fbbc05" d="M5.18 14.28a7.33 7.33 0 0 1 0-4.56V6.6H1.17a12 12 0 0 0 0 10.78z"/><path fill="#ea4335" d="M12 4.76c1.8 0 3.42.63 4.71 1.85l3.51-3.49A11.84 11.84 0 0 0 1.17 6.6l4.01 3.12A7.17 7.17 0 0 1 12 4.76Z"/></g>',
    globe:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.5" ry="9.5"/><path d="M2.5 12h19"/>'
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
  function mark(domain){
    if(typeof workspaceAppIcons!=='undefined'){
      const parts=domain.split('.');
      // Use only bundled data URLs, including in saved conversations.
      while(parts.length>=2){
        const src=workspaceAppIcons[parts.join('.')];
        if(typeof src==='string'&&src.startsWith('data:image/')){
          const img=node('img');
          img.alt='';
          img.src=src;
          return img;
        }
        parts.shift();
      }
    }
    return icon(/(^|\.)microsoft\.com$/.test(domain)?'ms':/(^|\.)google\.com$/.test(domain)?'g':'globe');
  }
  function chips(links){
    const row=node('div','st-sources');
    const add=({url,title,domain})=>{
      const a=node('a','st-source');
      a.href=url;
      a.target='_blank';
      a.rel='noopener noreferrer';
      a.title=title;
      a.setAttribute('aria-label',domain+' · '+title);
      a.dataset.interactive='';
      // Two filings from the same site need distinguishable labels.
      const repeated=links.some(item=>item.domain===domain&&item.url!==url);
      const label=repeated&&title!==domain?domain+' · '+title:domain;
      a.append(mark(domain),node('span','',label));
      row.append(a);
    };
    links.slice(0,3).forEach(add);
    if(links.length>3){
      const more=node('button','st-more','+'+(links.length-3));
      more.type='button';
      more.setAttribute('aria-label','Show '+(links.length-3)+' more sources');
      more.dataset.interactive='';
      more.onclick=e=>{
        e.stopPropagation();
        const before=more.previousSibling;
        more.remove();
        links.slice(3).forEach(add);
        before.nextSibling.focus();
      };
      row.append(more);
    }
    return row;
  }
  function queryLine(text){
    const line=node('span','st-query');
    line.append(icon('search'),node('span','',text));
    return line;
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
    const key=JSON.stringify([work.started,work.ms,steps,links,work.failed]);
    if(host.scoutKey===key&&host.firstChild)return;
    host.scoutKey=key;
    const old=host.querySelector(':scope > .st-track');
    const current=steps.at(-1);
    const active=live&&current&&!current.status;
    const details=old||node('details','st-track');
    if(!live||details.scoutStart!==work.started)details.open=false;
    details.scoutStart=work.started;
    details.classList.toggle('st-live',live);
    const summary=details.querySelector('summary')||node('summary');
    summary.dataset.interactive='';
    const main=node('span','st-heading');
    const countLabel=links.length+(links.length===1?' source':' sources');
    const sourcesOnly=!live && !Number.isFinite(work.ms) && !steps.length && links.length>0;
    const name=live?(active&&!transient.test(current.label)?current.label:'Thinking'):
      sourcesOnly?countLabel:'Worked for '+elapsed(Number(work.ms)||0);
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
    const body=node('div','st-list');
    const visible=distinctSteps(steps.filter(step=>!transient.test(step.label)),active?current:null);
    if(live&&visible.length&&active&&transient.test(current.label))visible.push(current);
    if(visible.length||links.length)main.append(icon('up'));
    else {
      summary.tabIndex=-1;
      summary.setAttribute('aria-disabled','true');
    }
    if(!live&&links.length&&!sourcesOnly){
      const count=node('span','st-count');
      const group=node('span','st-icons');
      [...new Set(links.map(link=>link.domain))].slice(0,2).forEach(domain=>group.append(mark(domain)));
      count.append(group,countLabel);
      main.append(count);
    }
    summary.replaceChildren(main);
    if(visible.length||links.length){
      summary.removeAttribute('tabindex');
      summary.removeAttribute('aria-disabled');
    }
    summary.onclick=e=>{if(!visible.length&&!links.length)e.preventDefault();};
    if(active&&Array.isArray(current.queries)&&current.queries.length)summary.append(queryLine(short(current.queries.at(-1),400)));
    else if(active&&current.detail)summary.append(node('span','st-sub',short(current.detail)));
    for(const step of visible){
      const running=active&&step===current;
      const row=node('div','st-step');
      const failed=step.status==='failed';
      const done=step.status==='done';
      const pin=node('span','st-pin '+(running?'st-spin':done?'st-check':failed?'st-error':'st-past'));
      if(done)pin.append(icon('tick'));
      if(failed)pin.textContent='!';
      const text=node('span',running?'st-now':'',step.label+(failed?' · Unsuccessful':''));
      if(running)text.setAttribute('aria-live','polite');
      row.append(pin,text);
      if(step.detail)row.append(node('span','st-sub',short(step.detail)));
      if(Array.isArray(step.queries))for(const text of step.queries.slice(0,12))row.append(queryLine(short(text,400)));
      body.append(row);
    }
    if(links.length)body.append(chips(links));
    if(!old){
      details.append(summary,body);
      host.replaceChildren(details);
    }else details.lastElementChild.replaceWith(body);
    host.dataset.timeline=live?'live':'complete';
  }
  function view(work){
    const host=node('div','scout-worklog');
    render(host,work);
    return host;
  }
  return {trace,start,finish,cite,snapshot,render,view,sources};
})();

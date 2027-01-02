// Presentation data is prepared locally. Only the reviewed rows and display
// options are sent. All viewers render the same server-issued revision.
function stageNumber(value){
  const s=String(value??'').trim();
  if(!/^[+-]?\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(s))
    throw Error('Use a number for every value. Check missing rows and separators.');
  const n=Number(s.replace(/[$,]/g,''));
  if(!Number.isFinite(n)||Math.abs(n)>1e12)throw Error('Value out of range.');
  return n;
}
function stageQuarter(rows,dateIndex,valueIndex,now=new Date()){
  const totals=new Map(),start=3*Math.floor(now.getMonth()/3);
  for(const row of rows){
    const value=String(row[dateIndex]??'').trim();
    const day=new Date(value+'T00:00:00Z');
    if(!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(+day)||day.toISOString().slice(0,10)!==value)
      throw Error('Use dates in YYYY-MM-DD format for the current quarter.');
    const month=day.getUTCMonth();
    if(day.getUTCFullYear()===now.getFullYear()&&month>=start&&month<start+3)
      totals.set(month,(totals.get(month)||0)+stageNumber(row[valueIndex]));
  }
  if(!totals.size)throw Error('No sales rows for the current calendar quarter.');
  return [...totals].sort(([a],[b])=>a-b).map(([month,value])=>[
    new Date(now.getFullYear(),month,1).toLocaleDateString('en-US',{month:'long'}),Number(value.toPrecision(15))]);
}
// Build plain editable snapshots on the host. All ranges refer to the selected
// visible worksheet. Shared coordinates restart at A1, with no workbook metadata.
function stageColumn(i){
  let name='';
  for(i++;i;i=Math.floor((i-1)/26))name=String.fromCharCode(65+(i-1)%26)+name;
  return name;
}
function stageSelection(cells,range){
  const width=cells.reduce((max,r)=>Math.max(max,r.length),0);
  let start=0,top=0,end=width-1,bottom=cells.length-1;
  if(range.trim()){
    const m=/^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})(?::\$?([A-Z]{1,3})\$?([1-9]\d{0,6}))?$/i.exec(range.trim());
    if(!m)throw Error('Enter a range such as B2:E12.');
    const index=s=>[...s.toUpperCase()].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
    start=index(m[1]);top=+m[2]-1;end=index(m[3]||m[1]);bottom=+(m[4]||m[2])-1;
  }
  if(start>end||top>bottom||bottom>=cells.length||end>=width)throw Error('Choose a range within the selected sheet.');
  if(bottom-top>=500||end-start>=32)throw Error('Select up to 500 rows and 32 columns.');
  return cells.slice(top,bottom+1).map(row=>Array.from({length:end-start+1},(_,i)=>
    String(row[start+i]??'').replace(/[\r\n\t]+/g,' ').trim()));
}
function stagePages(text,title,limit=1500){
  const pages=[];
  let heading='',body='';
  function flush(){
    if(body||heading)pages.push([heading||title,body||heading]);
    body=heading='';
  }
  for(let line of text.split(/\r?\n/)){
    if(/^#{1,6}\s+\S/.test(line)&&line.length<=140){
      flush();heading=line.replace(/^#{1,6}\s+/,'');continue;
    }
    if(!line.trim()&&!body)continue;
    if(body&&body.length+line.length>=limit)flush();
    while(line.length>limit){
      const space=line.lastIndexOf(' ',limit),at=space>limit/2?space:limit;
      body=line.slice(0,at);flush();line=line.slice(at).trimStart();
    }
    body=body?body+'\n'+line:line;
  }
  flush();return pages;
}
function stageTableSlides(rows,title){
  if(!rows.length)throw Error('Choose a range first.');
  const slides=[],head=rows[0].join('\t');
  let page=head,count=0;
  for(const row of rows.slice(1)){
    const line=row.join('\t');
    if(count&&(page.length+line.length>750||count>=7)){
      slides.push([title,page]);page=head;count=0;
    }
    page+='\n'+line;count++;
  }
  slides.push([title,page]);
  return slides;
}
function stageProcessRows(view){
  return view.blocks.flatMap((group,i)=>group.paths.flatMap(path=>
    path.steps.map((step,j)=>[String(i+1),group.kind,path.label,
      group.kind==='parallel'||path.parallel?'Parallel':String(j+1),step])));
}
function stageVisualSlides(v){
  const list=[];
  if(v.panels){
    let offset=0;
    for(const p of v.panels){
      const lines=p.rows.map(([label,n],i)=>{
        const ref=v.attribution?.[i+offset];
        return [label,n.toLocaleString('en-US',{maximumSignificantDigits:15}),...(ref?['['+ref[2]+']']:[])];
      });
      const name=[p.name,p.unit,p.period].filter(Boolean).join(' · ');
      list.push(...stageTableSlides([['Category','Value',...(v.attribution?['Source']:[])],...lines],name));
      offset+=p.rows.length;
    }
  }else if(v.blocks){
    if(v.proposed)list.push([v.title,v.notice]);
    for(const group of v.blocks){
      const name={branch:'Decision',parallel:'In parallel',sequence:'Steps'}[group.kind];
      const body=group.paths.map(p=>(p.label?p.label+' · ':'')+p.steps.join(p.parallel?' + ':' → ')).join('\n');
      list.push(...stagePages(body,name,540));
    }
  }else if(v.steps)list.push(...stagePages(v.steps.map((s,i)=>String(i+1)+'. '+s).join('\n'),v.title,520));
  else if(v.items)list.push(...v.items.map(([tag,label,body],i)=>[label,body+(v.attribution?.[i]?' ['+v.attribution[i][2]+']':'')]));
  else if(v.rows?.length&&v.style!=='board')list.push(...stageTableSlides([v.columns,...v.rows],v.title));
  if(!list.length)throw Error('Wait for a complete visual before preparing slides.');
  if(v.sources){
    const stamp='Checked '+new Date(v.checkedAt).toLocaleString()+(v.stale?' · Refresh failed':'');
    const evidence=v.sources.map((src,i)=>'['+(i+1)+'] '+[src.name,src.date,src.url].filter(Boolean).join(' · '));
    list.push(...stagePages([stamp,...evidence].join('\n'),'Sources',800));
  }
  return list;
}

function stageDrawing(strokes){
  const ns='http://www.w3.org/2000/svg';
  if(!Array.isArray(strokes)||!strokes.length)throw Error('Choose a nonempty drawing.');
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 720 420');svg.setAttribute('class','ms-strokes');
  svg.setAttribute('role','img');svg.setAttribute('aria-label','Shared drawing');
  const bg=document.createElementNS(ns,'rect');
  bg.setAttribute('width','720');bg.setAttribute('height','420');bg.setAttribute('fill','#000');svg.append(bg);
  for(const stroke of strokes){
    const line=document.createElementNS(ns,'polyline');
    const points=Array.isArray(stroke)?stroke:stroke.points;
    line.setAttribute('points',points.map(([x,y])=>Number(x)+','+Number(y)).join(' '));
    line.setAttribute('stroke',/^#[\da-f]{6}$/i.test(stroke.color)?stroke.color:'#ffffff');
    line.setAttribute('stroke-width',Number(stroke.width??2));line.setAttribute('stroke-linecap','round');
    line.setAttribute('fill','none');svg.append(line);
  }
  return svg;
}

// Changing a source filter invalidates the snapshot, including in-flight reads.
function stageSourcePicker({d,node,field,button,source,mode,valid,clear,accept,error,command}){
  const box=node('div','ms-source-picker');box.hidden=true;
  source.closest('.ms-stage-fields').after(box);
  const details=node('div','ms-stage-fields'),fields=node('div','ms-stage-fields'),dates=node('div','ms-stage-fields');
  const account=field('Connected app','select',box);
  box.append(details,fields,dates);
  const topic=field('Report','select',details),period=field('Period','select',details);
  const term=field('Search','input',fields);term.maxLength=80;
  const from=field('Start date','input',dates),to=field('End date','input',dates);
  from.type=to.type='date';
  const action=button('Load preview',()=>read(),'ms-load-source');
  fields.append(action);
  const choice=field('Select result','select',box);
  const notice=node('p','ms-hint');notice.setAttribute('role','status');
  const availability=node('details','ms-unavailable');
  const summary=node('summary','','Other connections'),explanation=node('p','ms-hint');
  availability.append(summary,explanation);box.append(availability);
  const setup=node('div','ms-source-options');
  setup.append(...box.children);
  const change=button('Change source settings',()=>{setup.hidden=false;change.hidden=true;account.focus();},'ms-source-change');
  change.hidden=true;
  box.append(setup,change,notice);
  const options=new Map();
  let bridge,active,abort,checked,snapshot,stamp;
  const isCurrent=signal=>!signal.aborted&&valid();
  function reset(){
    d.classList.toggle('ms-await-source',!box.hidden);
    abort?.abort();abort=new AbortController();
    clear();checked=snapshot=null;
    setup.hidden=false;change.hidden=true;
    notice.textContent='';choice.parentElement.hidden=true;
    action.disabled=false;action.textContent='Load preview';
    return abort.signal;
  }
  d.disposeSource=()=>abort?.abort();
  const datestr=day=>[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-');
  function configure(item){
    reset();active=item;
    const latest=new Date(),end=new Date();end.setDate(end.getDate()+6);
    from.value=datestr(latest);to.value=datestr(end);
    dates.hidden=!item?.calendar;
    fields.hidden=!item||item.tag==='file';
    fields.classList.toggle('ms-load-wide',!item?.filter);
    term.parentElement.hidden=!item?.filter;
    term.value='';term.placeholder=item?.filter||'';
    const topics=item?.topics||[];
    details.hidden=!topics.length;
    topic.replaceChildren(...topics.map(k=>new Option(k.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase()),k)));
    for(const k of topics)if(command.toLowerCase().includes(k.replaceAll('_',' ')))topic.value=k;
    const spans=['Last 7 days','Last 30 days','Today','Yesterday','Last 24 hours','This month'];
    period.replaceChildren(...spans.map(t=>new Option(t,t.toLowerCase().replaceAll(' ','_'))));
    for(const t of spans)if(command.toLowerCase().includes(t.toLowerCase()))period.value=t.toLowerCase().replaceAll(' ','_');
    function scope(){
      period.parentElement.hidden=!['revenue','customers','sales','top_products','new_deals','closed_deals','contacts','tickets','commits','pull_requests','issues','posts'].includes(topic.value);
    }
    scope();topic.onchange=()=>{reset();scope();};
    if(item?.calendar){
      if(/\btoday\b/i.test(command))to.value=from.value;
      else if(/\btomorrow\b/i.test(command)){
        latest.setDate(latest.getDate()+1);from.value=to.value=datestr(latest);
      }
    }
    if(item?.filter==='Ticker')term.value=command.match(/\b[A-Z]{2,5}\b/)?.[0]||'';
  }
  for(const el of [from,to,term,period])el.oninput=reset;
  term.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void read();}};
  async function read(selected){
    if(!active)return;
    const signal=reset(),entry=selected||active;
    notice.textContent='Loading private preview…';action.disabled=true;
    const params={topic:topic.value,period:period.value,term:term.value.trim(),start:from.value,end:to.value};
    try{
      const data=await bridge.read(entry.key,params,signal);
      if(!isCurrent(signal))return;
      if(data.choose){
        choice.replaceChildren(new Option('Choose '+data.choose.toLowerCase()+'…',''),...data.items.map(row=>new Option(row.name,row.key)));
        choice.parentElement.hidden=false;
        choice.onchange=()=>{const pick=data.items.find(i=>i.key===choice.value);if(pick)void read(pick);};
        notice.textContent=data.warning||'Choose a result to review privately.';
        return;
      }
      const span=active.topics&&!period.parentElement.hidden?' · '+period.selectedOptions[0].text:'';
      const name=[data.qualifier,entry.name+(active.topics?' · '+topic.selectedOptions[0].text:'')+span]
        .filter(Boolean).join(' · ').replace(/[\r\n\t]+/g,' ').slice(0,120);
      accept(data,name);
      d.classList.remove('ms-await-source');
      snapshot=data;action.textContent='Reload preview';
      if(source.value==='connected'){
        change.textContent='Change source settings';
        setup.hidden=true;change.hidden=false;
      }
      checked=signal;
      stamp=new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
      notice.textContent=[data.warning,active.tag!=='file'?'Snapshot at '+stamp:''].filter(Boolean).join(' · ');
    }catch(e){
      if(isCurrent(signal)){
        notice.textContent='';
        error(/No matching|No rows|account changed|Choose Document|No readable|Choose a smaller|Use a smaller|Choose a date|This source contains/i.test(e.message)||active.tag==='file'?e:Error('Unable to load this source. Check access and the selection.'));
      }
    }finally{if(isCurrent(signal))action.disabled=false;}
  }
  function groups(session){
    bridge=session;options.clear();
    const byName=new Map();
    for(const item of bridge.list(mode.value)){
      if(!byName.has(item.group)){
        const group=node('optgroup','');group.label=item.group;
        source.append(group);byName.set(item.group,group);
      }
      const option=new Option((item.type?item.type+' · ':'')+item.name,item.key);
      if(item.type)option.dataset.name=item.name;
      byName.get(item.group).append(option);options.set(item.key,item);
    }
  }
  function find(tag){
    return [...options.values()].find(i=>i.tag===tag)?.key;
  }
  async function connect(tag){
    configure(null);
    account.replaceChildren(new Option('Checking connections…',''));account.disabled=true;
    const signal=abort.signal;
    try{
      const data=await bridge.discover(signal);
      if(!isCurrent(signal))return;
      const matches=data.entries.filter(i=>tag==='plugins'
        ?command.toLowerCase().includes(i.name.split(' · ')[0].toLowerCase())
        :i.tag===tag);
      account.replaceChildren(new Option(data.entries.length?'Choose an app…':'No readable apps connected',''),
        ...data.entries.map(item=>new Option(item.name,item.key)));
      account.disabled=!data.entries.length;
      availability.hidden=!data.unreadable.length;
      explanation.textContent='Shortcuts or send-only connections cannot supply data here. '+data.unreadable.join(', ');
      account.onchange=()=>configure(data.entries.find(item=>item.key===account.value));
      if(matches.length===1){
        account.value=matches[0].key;account.onchange();
      }else if(matches.length>1)notice.textContent='Choose which account to use.';
      else if(tag&&tag!=='plugins')notice.textContent='This app is unavailable. Check its connection in Briq.';
      else if(data.incomplete)notice.textContent='Some account connections could not be verified.';
    }catch(e){
      if(isCurrent(signal)){account.replaceChildren(new Option('Unavailable',''));error(e);}
    }
  }
  function select(tag){
    active=null;
    const item=options.get(source.value);
    const connected=source.value==='connected';
    box.hidden=!connected&&!item;reset();
    account.parentElement.hidden=!connected;
    availability.hidden=true;
    if(connected){void connect(tag);return true;}
    if(!item)return false;
    configure(item);
    if(item.tag==='file')void read();
    return true;
  }
  async function verify(){
    if(!valid())throw Error('Meeting permissions changed.');
    if(box.hidden)return;
    if(!checked||!snapshot)throw Error('Load and review a preview before presenting.');
    const signal=checked;
    bridge.check(signal);
    if(snapshot.verify)await snapshot.verify(signal);
    bridge.check(signal);
    if(!isCurrent(signal)||checked!==signal)throw Error('The selection changed. Review it again.');
  }
  return {groups,select,find,verify};
}

function createScoutStage({node,button,notify,toast,host,workspace,cmd,current,speaking}){
  const container=document.querySelector('.meeting-video');
  const stage=node('section','ms-stage'),compact=button('Show presentation',()=>minimize(false),'ms-restore');
  stage.setAttribute('aria-label','Scout presentation');
  stage.hidden=compact.hidden=true;
  byId('tiles').after(stage,compact);
  const format=n=>n.toLocaleString('en-US',{maximumSignificantDigits:15});
  const saved=new Set();
  let editor,displayed,revision,owner,autoTimer,autoId;
  function pause(){
    clearTimeout(autoTimer);
    autoId=null;
    const toggle=stage.querySelector('.ms-auto');
    if(toggle)toggle.textContent='Play slides';
  }
  function advance(s,expected){
    clearTimeout(autoTimer);
    if(autoId!==s.id||!host()||s.kind!=='slides'||s.index===s.rows.length-1)return pause();
    const next=()=>{
      if(editor||!host()||autoId!==s.id||current()?.stageRevision!==expected||stage.hidden)return pause();
      if(speaking()||current().thinking){autoTimer=setTimeout(next,500);return;}
      cmd('stage',{action:'select',index:s.index+1,revision:expected}).catch(e=>{pause();notify(e.message);});
    };
    autoTimer=setTimeout(next,Math.max(8000,Math.min(45000,s.rows[s.index].join(' ').length*65)));
  }
  function closeEditor(){
    editor?.disposeSource?.();editor?.close();editor?.remove();editor=null;
  }
  function minimize(hide){
    if(hide||!displayed){
      pause();
      if(toast.parentElement===container)document.body.append(toast);
    }else container.prepend(toast);
    if(hide&&document.fullscreenElement===stage)document.exitFullscreen().catch(()=>{});
    if(hide)stage.classList.remove('ms-expanded');
    stage.hidden=hide||!displayed;
    compact.hidden=!hide||!displayed;
  }
  function expanded(){
    return document.fullscreenElement===stage||stage.classList.contains('ms-expanded');
  }
  function expandLabel(){
    const b=stage.querySelector('.ms-expand');
    if(b)b.textContent=expanded()?'Exit full screen':'Full screen';
  }
  document.addEventListener('fullscreenchange',expandLabel);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&stage.classList.contains('ms-expanded')&&!editor){stage.classList.remove('ms-expanded');expandLabel();}
  });
  document.addEventListener('keydown',e=>{
    if(!host()||stage.hidden||editor||displayed?.kind!=='slides'||e.repeat||e.defaultPrevented||
        e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||e.target?.closest?.('input,textarea,select,[contenteditable],dialog'))return;
    if(!expanded()&&!stage.contains(document.activeElement))return;
    const from=displayed.index,end=displayed.rows.length-1;
    const index=({ArrowRight:from+1,ArrowLeft:from-1,PageDown:from+1,PageUp:from-1,Home:0,End:end})[e.key];
    if(!Number.isInteger(index))return;
    e.preventDefault();
    if(index>=0&&index<=end&&index!==from)cmd('stage',{action:'select',index,revision}).catch(err=>notify(err.message));
  });
  async function expand(){
    if(document.fullscreenElement===stage)await document.exitFullscreen();
    else if(stage.classList.contains('ms-expanded'))stage.classList.remove('ms-expanded');
    else{
      try{await stage.requestFullscreen();}
      catch{stage.classList.add('ms-expanded');}
    }
    expandLabel();
  }
  // All edits stay in this dialog until a trusted host confirms the review.
  function pageView(page,index,count){
    const slide=node('article','ms-slide'),style=page.style||{};
    slide.dataset.layout=page.layout;
    slide.style.backgroundColor='#'+(style.background||'FFFFFF');
    slide.style.color='#'+(style.color||'162436');
    slide.style.fontFamily=style.font||'Arial';
    slide.style.textAlign=style.align?.toLowerCase()||(page.layout==='cover'?'center':'left');
    if(style.bold)slide.style.fontWeight='bold';
    if(style.accent)slide.style.setProperty('--deck-accent','#'+style.accent);
    const heading=node('h3','',page.title);
    if(style.headingFont)heading.style.fontFamily=style.headingFont;
    const body=node('div','ms-slide-body');
    const lines=page.body.split('\n');
    if(lines.length>1&&lines.every(l=>l.includes('\t'))){
      const matrix=node('table','ms-slide-data');
      for(const [i,line] of lines.entries()){
        const tr=matrix.insertRow();
        for(const c of line.split('\t'))tr.append(node(i?'td':'th','',c));
      }
      body.append(matrix);
    }else body.append(node('p','',page.body));
    if(page.layout==='columns')body.append(node('p','',page.right));
    slide.setAttribute('aria-label','Slide '+(index+1)+' of '+count);
    slide.append(node('small','','Slide '+(index+1)+' of '+count),heading,body);
    return slide;
  }
  function unpackDeck(s){
    return s.rows.map(([title,body],i)=>{
      const {layout=i?'standard':'cover',right='',style={}}=s.slides?.[i]||{};
      return {title,body,layout,right,style:{...style}};
    });
  }
  function deckEditor(field,status){
    const root=node('section','ms-deck-edit'),toolbar=node('div','ms-deck-buttons');
    const picker=field('Current slide','select',root);
    const canvas=node('div','ms-deck-preview');
    root.append(toolbar,canvas);
    const title=field('Slide heading','input',root);title.maxLength=140;
    const grid=node('div','ms-stage-fields');root.append(grid);
    const layout=field('Layout','select',grid),theme=field('Design','select',grid);
    const themes={
      Paper:['FFFFFF','162436','09635D'], Midnight:['111F39','F7FAFF','64D6CC'],
      Sage:['EBF3EA','153E2A','267254'], Plum:['382438','FFF5E5','F9BD77']
    };
    for(const [key,label] of [['cover','Cover'],['standard','Title and body'],['columns','Two columns']])layout.add(new Option(label,key));
    theme.add(new Option('Current colors',''));for(const name of Object.keys(themes))theme.add(new Option(name,name));
    const fields=node('div','ms-deck-copy');root.append(fields);
    const body=field('Slide text','textarea',fields),right=field('Right column','textarea',fields);
    for(const el of [body,right]){el.rows=4;el.maxLength=1200;}
    const styles=node('div','ms-stage-fields');root.append(styles);
    const align=field('Text alignment','select',styles);
    for(const k of ['Layout default','Left','Center','Right'])align.add(new Option(k,k));
    const font=field('Typeface','select',styles);
    for(const k of ['Keep current fonts','Arial','Georgia','Verdana','Helvetica','Calibri'])font.add(new Option(k,k));
    const weight=field('Text weight','select',styles);
    for(const k of ['Regular','Bold'])weight.add(new Option(k,k));
    const warning=node('p','ms-hint');
    warning.setAttribute('aria-live','polite');
    canvas.after(warning);
    let pages=[],at=0,undo=[],redo=[],typing;
    function snapshot(){return JSON.stringify({pages,at});}
    function remember(){
      undo.push(snapshot());if(undo.length>50)undo.shift();redo=[];
    }
    function restore(from,to){
      if(!from.length)return;
      to.push(snapshot());({pages,at}=JSON.parse(from.pop()));show();
    }
    function change(fn){remember();fn();show();}
    // Toolbar buttons are synchronous. Do not let the generic async
    // button wrapper restore an enabled state after the last page moves.
    function editButton(label,fn){
      const b=node('button','',label);b.type='button';b.onclick=fn;return b;
    }
    const add=editButton('Add slide',()=>change(()=>pages.splice(++at,0,{title:'',body:'',layout:'standard',right:'',style:{}})));
    const duplicate=editButton('Duplicate',()=>change(()=>{const copy=structuredClone(pages[at]);pages.splice(++at,0,copy);}));
    const remove=editButton('Delete slide',()=>change(()=>{pages.splice(at,1);at=Math.min(at,pages.length-1);}));
    const move=delta=>change(()=>{
      const page=pages.splice(at,1)[0];at+=delta;pages.splice(at,0,page);
    });
    const earlier=editButton('Move up',()=>move(-1)),later=editButton('Move down',()=>move(1));
    const back=editButton('Undo',()=>restore(undo,redo)),again=editButton('Redo',()=>restore(redo,undo));
    const applyAll=editButton('Apply design to all',()=>change(()=>{
      const {background,color,accent}=pages[at].style;
      for(const page of pages){
        // Preserve the layout, fonts and alignment of the receiving slides.
        for(const [key,value] of Object.entries({background,color,accent})){
          if(value)page.style[key]=value;
          else delete page.style[key];
        }
      }
    }));
    toolbar.append(add,duplicate,earlier,later,remove,back,again,applyAll);
    function paint(){
      const p=pages[at];
      canvas.replaceChildren(pageView(p,at,pages.length));
      picker.options[at].text=(at+1)+'. '+(p.title||'Untitled');
      back.disabled=!undo.length;again.disabled=!redo.length;applyAll.disabled=pages.length<2;
      const crowded=pages.flatMap((page,i)=>{
        const limit=page.layout==='columns'?260:page.layout==='cover'?180:490;
        const long=text=>text.length>limit||text.split('\n').length>7;
        return page.title.length>70||long(page.body)||long(page.right)?[i+1]:[];
      });
      warning.hidden=!crowded.length;
      warning.textContent=crowded.length?'Check slide '+crowded.join(', ')+'. Long text may wrap outside the slide in PowerPoint.':'';

    }
    function show(){
      typing=null;status.textContent='';
      picker.replaceChildren(...pages.map((p,i)=>new Option((i+1)+'. '+(p.title||'Untitled'),String(i))));
      picker.selectedIndex=at;
      const p=pages[at];title.value=p.title;body.value=p.body;right.value=p.right;
      layout.value=p.layout;right.parentNode.hidden=p.layout!=='columns';
      fields.classList.toggle('ms-stage-fields',p.layout==='columns');
      align.value=p.style.align||'Layout default';
      weight.value=p.style.bold?'Bold':'Regular';
      font.selectedIndex=0;
      if(p.style.font===p.style.headingFont&&[...font.options].some(o=>o.value===p.style.font))font.value=p.style.font;
      theme.value=Object.keys(themes).find(key=>themes[key].join('')===[p.style.background,p.style.color,p.style.accent].join(''))||'';
      earlier.disabled=at===0;later.disabled=at===pages.length-1;remove.disabled=pages.length<2;
      add.disabled=duplicate.disabled=pages.length>=40;paint();
    }
    picker.onchange=()=>{at=picker.selectedIndex;show();};
    for(const [el,k] of [[title,'title'],[body,'body'],[right,'right']]){
      el.oninput=()=>{
        if(typing!==el)remember();
        typing=el;pages[at][k]=el.value;paint();
      };
      el.onblur=()=>{typing=null;};
    }
    layout.onchange=()=>{
      const p=pages[at],next=layout.value;
      if(next!=='columns'&&p.right&&[p.body,p.right].filter(Boolean).join('\n').length>1200){
        layout.value=p.layout;status.textContent='Shorten the text before merging columns.';return;
      }
      change(()=>{
        if(next!=='columns'&&p.right){p.body=[p.body,p.right].filter(Boolean).join('\n');p.right='';}
        p.layout=next;
      });
    };
    theme.onchange=()=>{if(theme.value)change(()=>{
      const [background,color,accent]=themes[theme.value];
      Object.assign(pages[at].style,{background,color,accent});
    });};
    align.onchange=()=>change(()=>{
      if(align.selectedIndex)pages[at].style.align=align.value;
      else delete pages[at].style.align;
    });
    weight.onchange=()=>change(()=>{pages[at].style.bold=weight.value==='Bold';});
    font.onchange=()=>{if(font.selectedIndex)change(()=>Object.assign(pages[at].style,{font:font.value,headingFont:font.value}));};
    return {root,load(s){
      pages=unpackDeck(s);at=s.index||0;undo=[];redo=[];
      if(!pages.length)throw Error('The deck has no slides.');
      show();
    },read(){
      const empty=pages.findIndex(p=>!p.title.trim());
      if(empty>=0){at=empty;show();title.focus();throw Error('Add a heading to slide '+(empty+1)+'.');}
      return {rows:pages.map(p=>[p.title,p.body.trim()]),
        slides:pages.map(({layout,right,style})=>({layout,right:right.trim(),style})),index:at};
    }};
  }

  function review({deck=false,command='',body='',title='',metric='',spoken=false,existing,
    format,sourceTag,connected,useVisual=false,visualRevision,meeting=false}={}){
    pause();
    if(sharing)return notify('Stop sharing your screen before reviewing workspace files.');
    const visual=current()?.visual;
    if(visualRevision&&visualRevision!==visual?.revision)return notify('That visual changed. Ask again to use the newest result.');
    if(!host()||!current())return notify('Invite Scout as host to present in this meeting.');
    closeEditor();
    const sessionId=current().id,expected=current().stageRevision;
    const d=editor=node('dialog','ms-dialog ms-stage-editor');
    d.setAttribute('aria-label','Review presentation');
    d.oncancel=e=>{e.preventDefault();closeEditor();};
    const heading=node('div','ms-bar');
    heading.append(node('i','ms-orb'),node('h2','','Present with Scout'));
    d.append(heading,node('p','ms-hint',command||'Private preview · Only the content below will be shared.'));
    function field(label,tag='input',parent=d){
      const l=node('label','',label),el=node(tag,'');
      el.setAttribute('aria-label',label);l.append(el);parent.append(l);
      return el;
    }
    const group=node('div','ms-stage-fields');d.append(group);
    const mode=field('Format','select',group),source=field('Source','select',group);
    mode.add(new Option('Dashboard','dashboard'));mode.add(new Option('Slides','slides'));
    mode.add(new Option('Sheet','sheet'));mode.add(new Option('Document','document'));
    mode.value=existing?.kind||format||(deck?'slides':'dashboard');
    const selection=node('div','ms-stage-fields ms-selection');selection.hidden=true;d.append(selection);
    const worksheet=field('Worksheet','select',selection),range=field('Range','input',selection);
    range.placeholder='All visible cells';
    const initialRange=command.match(/\b[A-Z]{1,3}\d+:[A-Z]{1,3}\d+\b/i)?.[0]||'';
    const name=field('Presentation title');name.maxLength=120;
    const axes=node('div','ms-stage-fields');axes.hidden=true;d.append(axes);
    const category=field('Labels','select',axes),measure=field('Values','select',axes);
    const config=node('div','ms-stage-fields');d.append(config);
    const unit=field('Measure','input',config),style=field('View','select',config);
    unit.maxLength=64;
    for(const k of ['bar','line','table'])style.add(new Option(k[0].toUpperCase()+k.slice(1),k));
    style.value=existing?.style||(/\bline\b/i.test(command)?'line':'bar');
    const hint=node('p','ms-hint ms-format-hint');d.append(hint);
    const input=field('Content','textarea');input.rows=7;input.spellcheck=false;
    const speak=field('Explain aloud to everyone');speak.type='checkbox';speak.checked=existing?.narrate??true;
    speak.parentElement.className='ms-stage-speak';
    const status=node('div','ms-stage-error');status.setAttribute('role','alert');d.append(status);
    const pages=deckEditor(field,status);
    const openDeck=button('Edit individual slides',()=>{
      try{usePages({rows:input.value.trim()?parse():[['','']]});}catch(e){error(e);}
    });
    d.insertBefore(openDeck,speak.parentElement);d.insertBefore(pages.root,speak.parentElement);
    function usePages(data){
      if(data.rows.length>40)throw Error('Use at most 40 slides.');
      pages.load(data);
      pages.root.hidden=false;
      openDeck.hidden=input.parentNode.hidden=true;
      hint.textContent='Review each slide before presenting. Speaker notes and media stay private.'+
        (data.simplified?' This preview omits embedded charts, images and custom objects.':'');
    }
    const quarter=/\bthis quarter\b/i.test(command);
    const sales=/\b(?:sales|revenue)\b/i.test(command);
    const valid=()=>editor===d&&!sharing&&host()&&current()?.id===sessionId&&
      (!spoken||current().sharing.includes(session.id)&&state().audio);
    d.canPresent=valid;
    let w,table,extra,bridge,drawing;
    const fileVersions=new Map();
    const serialize=rows=>mode.value==='sheet'?rows.map(r=>r.join('\t')).join('\n'):
      deck||mode.value==='document'?rows.map(([t,b])=>[t,b].filter(Boolean).join('\n')).join('\n---\n'):
      rows.map(([t,v])=>String(t??'').replace(/[\r\n\t]/g,' ')+'\t'+v).join('\n');
    function error(e){status.textContent=e.message;}
    const preview=node('div','ms-drawing');preview.hidden=true;
    input.parentElement.after(preview);
    const picker=stageSourcePicker({d,node,field,button,source,mode,valid,command,error,
      clear(){
        extra=table=drawing=null;
        pages.root.hidden=true;openDeck.hidden=!deck;input.parentNode.hidden=false;
        axes.hidden=selection.hidden=preview.hidden=true;
        input.value=status.textContent='';
        preview.replaceChildren();
      },
      accept(data,label){
        name.value=label;
        if(data.tables){
          extra=data.tables;selection.hidden=false;
          worksheet.replaceChildren(...extra.map((t,i)=>new Option(t.name,String(i))));
          updateSelection();
        }else if(data.drawing){
          showDrawing(data.drawing);
        }else if(data.text||data.slides){
          if(mode.value==='dashboard')throw Error('Choose Document or Slides for this source.');
          const pages=data.slides||stagePages(data.text,label,deck?500:1500);
          input.value=mode.value==='sheet'?serialize([['Title','Text'],...pages.map(r=>r.map(v=>v.replace(/[\r\n\t]+/g,' ')))]):serialize(pages);
        }else throw Error('No readable content in this source.');
      }
    });
    function showDrawing(strokes){
      preview.replaceChildren(stageDrawing(strokes));
      drawing=strokes;preview.hidden=false;
      input.value='Drawing\n'+name.value;
    }
    function importTable(){
      input.value='';status.textContent='';
      try{
        if(category.value===measure.value)throw Error('Choose two different columns.');
        const x=+category.value,y=+measure.value;
        if(measure.value==='count'){
          const counts=new Map();
          for(const row of table.rows){
            const key=row[x]||'(Blank)';
            counts.set(key,(counts.get(key)||0)+1);
          }
          if(!counts.size||counts.size>100)throw Error('Choose a column with 1–100 groups or filter the selection.');
          unit.value='Count by '+table.columns[x];
          input.value=serialize([...counts]);return;
        }
        const currency=table.columns.findIndex(c=>/^currency$/i.test(c));
        if(currency>=0&&new Set(table.rows.map(r=>r[currency]).filter(Boolean)).size>1)
          throw Error('Select a single currency or present a sheet.');
        unit.value=table.columns[y];
        const rows=quarter?stageQuarter(table.rows,x,y):table.rows.map(r=>[r[x],stageNumber(r[y])]);
        if(!rows.length||rows.length>100)throw Error('Select or paste 1–100 rows for the dashboard.');
        if(rows.some(r=>!String(r[0]??'').trim()))throw Error('Add a label to every source row.');
        input.value=serialize(rows);
      }catch(e){error(e);}
    }
    category.onchange=measure.onchange=importTable;
    function readSelection(){
      const rows=stageSelection(table.cells,range.value);
      input.value=mode.value==='sheet'?serialize(rows):serialize(stageTableSlides(rows,name.value));
    }
    function updateSelection(){
      axes.hidden=true;
      input.value=status.textContent='';
      try{
        if(extra){
          const cells=extra[+worksheet.value].cells.map(r=>r.map(v=>String(v??'').replace(/[\r\n\t]+/g,' ').trim()));
          table={cells,columns:cells[0],rows:cells.slice(1)};
        }else table=w.meetingStageData(source.value,worksheet.value);
        if(mode.value==='dashboard'){
          if(range.value){
            const [columns,...rows]=stageSelection(table.cells,range.value);
            table={...table,columns,rows};
          }
          setupAxes();
        }else readSelection();
      }catch(e){error(e);}
    }
    range.oninput=worksheet.onchange=updateSelection;
    function setupAxes(){
      if(!table.columns?.length||table.columns.length<2)throw Error('Choose a range containing labels and a measure.');
      for(const el of [category,measure]){
        el.replaceChildren();
        table.columns.forEach((v,i)=>el.add(new Option(v||'Column '+(i+1),String(i))));
      }
      const date=table.columns.findIndex(c=>/\bdate\b/i.test(c));
      const amount=table.columns.findIndex(c=>/\b(sales|revenue|amount)\b/i.test(c));
      category.selectedIndex=quarter&&date>=0?date:0;
      measure.selectedIndex=sales&&amount>=0?amount:1;
      if(extra){
        measure.add(new Option('Count rows by label','count'));
        const group=table.columns.findIndex(c=>c&&command.toLowerCase().includes('by '+c.toLowerCase()));
        if(group>=0)category.selectedIndex=group;
        const numeric=table.columns.map((_,i)=>i).filter(i=>i!==category.selectedIndex&&table.rows.every(row=>{
          try{stageNumber(row[i]);return true;}catch{return false;}
        }));
        const preferred=numeric.find(i=>command.toLowerCase().includes(table.columns[i].toLowerCase().split(' · ')[0]));
        const net=numeric.find(i=>/^net\b/i.test(table.columns[i]));
        if(!numeric.length||/\b(?:count|how many|number of)\b/i.test(command)){
          const status=table.columns.findIndex(c=>/^(?:status|stage|type|kind|project|assignee|author)$/i.test(c));
          if(group<0&&status>=0)category.selectedIndex=status;
          measure.value='count';
        }else measure.selectedIndex=preferred??(sales?net:undefined)??numeric[0];
      }
      axes.hidden=false;importTable();
    }
    let sourceVersion=0;
    function load(autoTag){
      range.value=initialRange;
      const version=++sourceVersion;
      pages.root.hidden=true;openDeck.hidden=!deck;input.parentNode.hidden=false;
      name.value=title||(sales?(quarter?'This quarter’s sales':'Sales'):deck?'Meeting slides':'Meeting dashboard');
      unit.value=metric||(sales?'Sales':'Value');
      if(mode.value==='document'||mode.value==='sheet')name.value=title||(mode.value==='sheet'?'Shared sheet':'Shared document');
      if(picker.select(autoTag)||source.value==='manual')return;
      if(source.value==='visual'){
        try{
          name.value=visual.title;
          input.value=serialize(stageVisualSlides(visual));
        }catch(e){error(e);}
        return;
      }
      if(source.value==='draft'){
        if(existing?.drawing)showDrawing(existing.drawing);
        if(deck&&existing){usePages(existing);return;}
        input.value=existing?serialize(existing.rows):deck?serialize([[name.value,''],
          ...body.split('\n').filter(Boolean).map((line,i)=>['Point '+(i+1),line])]):body;
        return;
      }
      if(source.value==='meeting'){
        request('participant').then(({recap})=>{
          if(!valid()||version!==sourceVersion||source.value!=='meeting'||!recap||input.value||!pages.root.hidden)return;
          const decisions=/\bdecisions?\b/i.test(command),actions=/\b(?:actions?|tasks?|next steps)\b/i.test(command);
          const sections=[];
          if(meeting&&!decisions&&!actions&&recap.highlights?.length)sections.push(['Discussion',recap.highlights]);
          if(decisions||!actions)sections.push(['Decisions',recap.decisions]);
          if(actions||!decisions)sections.push(['Action items',recap.tasks]);
          if(deck){
            input.value=serialize(sections.flatMap(([label,items])=>items.map((item,i)=>[label+' · '+(i+1),item])));
          }else{
            name.value=sections.length===2?'Meeting decisions and actions':sections[0][0]+' by speaker';unit.value='Count';
            if(sections.length===2)input.value=serialize(sections.map(([label,items])=>[label,items.length]));
            else{
              const counts=new Map();
              for(const item of sections[0][1]){
                const speaker=item.split(' · ')[0];
                counts.set(speaker,1+(counts.get(speaker)||0));
              }
              input.value=serialize([...counts]);
            }
          }
          if(!input.value)status.textContent='No matching items in the meeting recap yet.';
        }).catch(error);
        return;
      }
      try{
        table=w.meetingStageData(source.value);
        if(!quarter||mode.value!=='dashboard')name.value=source.selectedOptions[0].dataset.name;
        if(table.text!==undefined){input.value=serialize(stagePages(table.text,name.value,deck?500:1500));return;}
        if(table.cells){
          selection.hidden=false;
          worksheet.replaceChildren(...table.tabs.map(v=>new Option(v,v)));
          worksheet.value=table.tab;
          updateSelection();return;
        }
        if(deck&&table.slides){usePages(table);return;}
        if(deck){input.value=serialize(table.columns?stageTableSlides([table.columns,...table.rows],name.value):table.rows);return;}
        setupAxes();
      }catch(e){error(e);}
    }
    function sources(first=false){
      deck=mode.value==='slides';
      config.hidden=mode.value!=='dashboard';
      input.classList.toggle('ms-cell-input',mode.value==='sheet');
      hint.textContent=mode.value==='sheet'?'Only the values below will be shared. Use tabs between cells. The selection starts at A1 for viewers.':
        mode.value==='document'?'Review each page title and text. Separate pages with --- on its own line.':
        deck?'One title line followed by slide text. Separate slides with --- on its own line. Only text is shared.':
        'One label and value per line, separated by a tab or comma. Choose a visible tab or a range with a header.'+(quarter?' Files are grouped by month for the current calendar quarter.':'');
      input.placeholder=mode.value==='sheet'?'Region\tBudget\nNorth\t1500':mode.value==='document'?'Page title\nText':deck?'Slide title\nKey point\n---\nNext slide\nDetails':'January, 1200\nFebruary, 1400';
      source.replaceChildren(new Option('Enter manually','manual'));
      if(deck||!config.hidden)source.add(new Option('Meeting recap','meeting'));
      if(deck&&visual&&!visual.example&&visual.style!=='board')source.add(new Option('Shared visual','visual'));
      if(first&&(body||existing)){source.add(new Option('Current draft','draft'));source.value='draft';}
      else if(first&&deck&&useVisual&&source.querySelector('[value=visual]'))source.value='visual';
      else if(first&&!sourceTag&&(deck||!config.hidden)&&(meeting||/\b(decisions?|action items?|meeting recap)\b/i.test(command)))source.value='meeting';
      if(w){
        try{addFiles();}catch(e){picker.select();error(e);return;}
      }
      load();
    }
    source.onchange=()=>load();mode.onchange=()=>sources();
    function parse(){
      if(!name.value.trim()||!input.value.trim())throw Error('Choose a source or enter the title and content first.');
      if(mode.value==='sheet'){
        const rows=input.value.replace(/\r/g,'').split('\n').map(line=>line.split('\t').map(cell=>cell.trim()));
        if(rows.some(r=>r.length!==rows[0].length))throw Error('Use the same number of cells on every row.');
        return rows;
      }
      if(deck||mode.value==='document')return input.value.trim().split(/\n---[ \t]*(?:\n|$)/).map(part=>{
        const [t,...rest]=part.trim().split('\n');
        return [t,rest.join('\n')];
      });
      if(!unit.value.trim())throw Error('Name the measure.');
      return input.value.trim().split('\n').map(line=>{
        const i=line.includes('\t')?line.indexOf('\t'):line.indexOf(',');
        if(i<1)throw Error('Each row needs a label and a value.');
        return [line.slice(0,i).trim(),stageNumber(line.slice(i+1))];
      });
    }
    const send=button(existing?'Update for everyone':'Present to everyone',async e=>{
      try{
        if(source.value==='visual'&&visual.revision!==current()?.visual?.revision)throw Error('The shared visual changed. Review the newest result before presenting.');
        if(!e.isTrusted||!valid())throw Error('Meeting permissions changed. Review again.');
        const values=deck&&!pages.root.hidden?pages.read():{rows:parse()};
        if(!name.value.trim())throw Error('Enter a presentation title.');
        const content={kind:mode.value,title:name.value.trim(),...values,metric:unit.value.trim(),style:style.value,narrate:speak.checked};
        // Previewing a page must not change the opening slide of a new deck.
        if(!existing||source.value!=='draft')delete content.index;
        if(drawing)content.drawing=drawing;
        const signature=()=>JSON.stringify([deck&&!pages.root.hidden?pages.read():null,
          [...d.querySelectorAll('input,textarea,select')].map(el=>[el.value,el.checked])]);
        const reviewed=signature();
        send.disabled=true;await picker.verify();
        if(fileVersions.has(source.value)){
          bridge?.check();
          const file=w.meetingStageSources(mode.value).find(item=>item.id===source.value);
          if(!file||file.updated!==fileVersions.get(file.id))throw Error('The file changed. Reopen the preview.');
        }
        if(!valid()||signature()!==reviewed)throw Error('The preview changed. Review it again.');
        await cmd('stage',{action:'start',content,revision:expected,editing:existing?.id});
        if(editor===d)closeEditor();
      }catch(err){error(err);}finally{send.disabled=false;}
    },'ms-primary');
    const actions=node('div','ms-stage-actions ms-review-actions');
    actions.append(send,button('Cancel',closeEditor,'ms-wide'));
    d.append(actions);
    document.body.append(d);sources(true);d.showModal();
    function addFiles(){
      fileVersions.clear();
      if(bridge?.full)source.add(new Option('Connected apps…','connected'));
      const files=w.meetingStageSources(mode.value);
      const names=new Set(),duplicates=new Set();
      for(const f of files){
        fileVersions.set(f.id,f.updated);
        const key=f.type+' · '+f.name;
        if(names.has(key))duplicates.add(key);
        names.add(key);
      }
      for(const f of files){
        const key=f.type+' · '+f.name;
        const detail=duplicates.has(key)?' · '+(f.artifact?'Meeting artifact':'Workspace')+
          (f.updated?' · '+new Date(f.updated).toLocaleString():''):'';
        const opt=new Option(key+detail,f.id);opt.dataset.name=f.name;source.add(opt);
      }
      if(bridge)picker.groups(bridge);
    }
    workspace().then(win=>{
      if(!valid())return;
      w=win;bridge=w.meetingSourceSession?.();addFiles();
      if(source.value==='manual'&&!input.value&&!existing){
        if(sourceTag&&sourceTag!=='file'){
          const key=connected?'connected':picker.find(sourceTag);
          if(!bridge?.full||!key)return error(Error('Enable Entire workspace in Scout settings to use this source.'));
          source.value=key;load(sourceTag);return;
        }
        const words=s=>' '+s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
        const key=words(command);
        const matches=[...source.options].filter(o=>o.dataset.name&&words(o.dataset.name).length>=5&&key.includes(words(o.dataset.name)));
        if(matches.length===1){source.value=matches[0].value;load();}
        else if(matches.length>1)status.textContent='Several files match. Choose one from Source to preview it privately.';
      }
    }).catch(()=>{if(valid())hint.append(' Workspace files unavailable. Paste content here.');});
  }
  function download(s){
    const deck=s.kind==='slides',doc=s.kind==='document',sheet=s.kind==='sheet';
    const quote=v=>typeof v==='number'?String(v):'"'+v.replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"';
    const text=deck?unpackDeck(s).map(p=>[p.title,p.body,p.right].filter(Boolean).join('\n')).join('\n---\n'):
      doc?s.rows.map(r=>r.join('\n')).join('\n---\n'):
      (sheet?s.rows:[['Label',s.metric],...s.rows]).map(r=>r.map(quote).join(',')).join('\r\n');
    let file=new Blob([text],{type:deck||doc?'text/plain':'text/csv'}),extension=deck||doc?'.txt':'.csv';
    if(s.drawing){
      file=new Blob([new XMLSerializer().serializeToString(stageDrawing(s.drawing))],{type:'image/svg+xml'});
      extension='.svg';
    }else if(deck){
      try{
        // Guests may have no workspace session. Export only the shared stage,
        // without opening a private workspace or copying notes and embedded media.
        const content=unpackDeck(s).map(({title,body,layout,right,style})=>{
          const {background,color,accent,font,headingFont,align,bold}=style;
          return [title,body,layout,right,{background,color,accent,font,headingFont,align,bold}];
        });
        file=new Blob([powerpointPackage({content})],{
          type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        });
        extension='.pptx';
      }catch{notify('PowerPoint export unavailable. Downloading slide text.');}
      if(!displayed||displayed.id!==s.id)return;
    }
    const a=node('a','');
    a.href=URL.createObjectURL(file);
    a.download=s.title+extension;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  function graph(s,update){
    const plot=node('div','ms-plot'),{rows,index,style,metric}=s;
    const values=rows.map(r=>r[1]),min=Math.min(0,...values),max=Math.max(0,...values);
    const y=v=>100*(max-v)/(max-min||1);
    const quote=i=>rows[i][0]+' · '+format(rows[i][1]);
    const info=node('p','ms-inspect');
    const hint=()=>index!==null?'Highlighted for everyone · '+quote(index):
      host()?'Select a point to highlight it for everyone.':'Select a point to inspect its value.';
    info.textContent=hint();info.setAttribute('aria-live','polite');
    const stats=node('div','ms-stats');
    const comparison=rows.length===2&&rows[0][0]==='Previous'&&rows[1][0]==='Current';
    const delta=values[1]-values[0];
    const statsData=comparison?[['Current · '+metric,format(values[1])],['Previous · '+metric,format(values[0])],
      ['Change',(delta>0?'+':'')+format(delta)]]:[['Total '+metric,format(values.reduce((a,b)=>a+b,0))],
      ['High · '+rows[values.indexOf(Math.max(...values))][0],format(Math.max(...values))],
      [metric+' · '+rows.length+(rows.length===1?' point':' points'),format(Math.min(...values))+' – '+format(Math.max(...values))]];
    for(const [label,value] of statsData){
      const stat=node('div','');stat.append(node('small','',label),node('strong','',value));stats.append(stat);
    }
    const scroll=node('div','ms-plot-scroll'),grid=node('div','ms-plot-grid');
    grid.dataset.view=style;
    if(style!=='table'){
      grid.style.minWidth=rows.length*82+'px';
      grid.style.setProperty('--zero',y(0)+'%');
      if(style==='line'&&rows.length>1){
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
        svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
        const line=document.createElementNS(ns,'polyline');
        line.setAttribute('points',values.map((v,i)=>100*(i+.5)/rows.length+','+y(v)).join(' '));
        line.setAttribute('vector-effect','non-scaling-stroke');svg.append(line);grid.append(svg);
      }
    }
    rows.forEach(([label,value],i)=>{
      const point=button('',()=>{
        if(host())return update('select',{index:i===index?null:i});
        info.textContent=quote(i);
      },'ms-point');
      point.dataset.point=i;point.title=quote(i);
      point.setAttribute('aria-label',quote(i));point.setAttribute('aria-pressed',String(i===index));
      point.onmouseenter=point.onfocus=()=>{info.textContent=quote(i);};
      point.onmouseleave=point.onblur=()=>{info.textContent=hint();};
      point.append(node('span','ms-point-label',label),node('b','',format(value)));
      if(style!=='table'){
        const shape=node('i','');
        if(style==='bar'){
          shape.style.top=Math.min(y(0),y(value))+'%';
          shape.style.height=Math.abs(y(0)-y(value))+'%';
          if(value<0)shape.className='ms-negative';
        }else shape.style.top=y(value)+'%';
        point.append(shape);
      }
      grid.append(point);
    });
    scroll.append(grid);plot.append(stats,scroll,info);
    if(index!==null)requestAnimationFrame(()=>grid.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'}));
    return plot;
  }
  function render(s){
    const deck=s.kind==='slides',doc=s.kind==='document',sheet=s.kind==='sheet',expected=revision;
    if(autoId)advance(s,expected);
    const update=(action,extra)=>cmd('stage',{action,revision:expected,...extra});
    const head=node('div','ms-stage-top'),foot=node('div','ms-stage-bottom');
    const brand=node('span','ms-stage-brand','Scout · '+(s.drawing?'Drawing':deck?'Slides':sheet?'Sheet':doc?'Document':'Live dashboard'));
    brand.prepend(node('i','ms-orb'));
    head.append(brand,button('Full screen',expand,'ms-expand'),button('Minimize',()=>minimize(true)));
    const content=node('div','ms-stage-content');
    const title=node('h2','',s.title);
    content.append(title);
    if(s.drawing)content.append(stageDrawing(s.drawing),node('p','',s.rows[0][1]));
    else if(sheet){
      const wrap=node('div','ms-cells'),tbl=node('table','');
      tbl.setAttribute('aria-label',s.title);
      const header=tbl.createTHead().insertRow();
      header.append(node('th',''));
      s.rows[0].forEach((_,i)=>header.append(node('th','',stageColumn(i))));
      const data=tbl.createTBody();
      s.rows.forEach((r,i)=>{
        const tr=data.insertRow(),num=node('th','');
        if(host())num.append(button(String(i+1),()=>update('select',{index:i})));
        else num.textContent=String(i+1);
        tr.append(num);
        if(i===s.index)tr.setAttribute('aria-current','true');
        for(const text of r)tr.append(node('td','',text));
      });
      wrap.append(tbl);content.append(wrap);
      requestAnimationFrame(()=>{
        const row=data.rows[s.index];
        if(row)wrap.scrollTop=Math.max(0,row.offsetTop-wrap.clientHeight/2);
      });
    }else if(deck){
      const slide=pageView(unpackDeck(s)[s.index],s.index,s.rows.length);
      slide.setAttribute('aria-live','polite');
      const mat=node('div','ms-slide-mat');mat.append(slide);content.append(mat);
      if(host()){
        const jump=node('select','ms-slide-jump');
        jump.setAttribute('aria-label','Go to slide');
        s.rows.forEach(([heading],i)=>jump.add(new Option((i+1)+'. '+heading,String(i))));
        jump.selectedIndex=s.index;
        jump.onchange=()=>update('select',{index:jump.selectedIndex});
        foot.append(jump);
      }
    }else if(doc){
      const slide=node('article','ms-page'),[heading,body]=s.rows[s.index];
      slide.setAttribute('aria-live','polite');
      slide.append(node('small','','Page '+(s.index+1)+' of '+s.rows.length),node('h3','',heading),node('p','',body));
      content.append(slide);
    }else content.append(graph(s,update));
    if(host()){
      if((deck||doc||sheet)&&!s.drawing){
        const part=deck?'slide':doc?'page':'row';
        for(const [label,offset] of [['Previous '+part,-1],['Next '+part,1]]){
          const index=s.index+offset;
          const b=button(label,()=>update('select',{index}));
          b.disabled=index<0||index>=s.rows.length;foot.append(b);
        }
        if(doc){
          const jump=node('select','ms-jump');
          jump.setAttribute('aria-label','Go to '+part);
          s.rows.forEach(([title],i)=>jump.add(new Option((i+1)+' · '+title,String(i))));
          jump.value=String(s.index);
          jump.onchange=()=>update('select',{index:Number(jump.value)}).catch(e=>notify(e.message));
          foot.append(jump);
        }
        if(deck&&s.index<s.rows.length-1){
          const toggle=button(autoId?'Pause slides':'Play slides',()=>{
            if(autoId)return pause();
            autoId=s.id;toggle.textContent='Pause slides';advance(s,expected);
          },'ms-auto');
          foot.append(toggle);
        }
      }else if(s.kind==='dashboard'){
        for(const style of ['bar','line','table']){
          const b=button(style[0].toUpperCase()+style.slice(1),()=>update('style',{style}));
          b.setAttribute('aria-pressed',String(style===s.style));foot.append(b);
        }
      }
      const explain=button('Explain aloud',()=>update('explain'));explain.disabled=current().muted;
      explain.className='ms-explain';
      foot.append(explain,button('Edit',()=>review({existing:s,deck,metric:s.metric,title:s.title})));
    }
    const save=button(saved.has(s.id)?'Saved to Artifacts':'Save to Artifacts',async()=>{
      const w=await workspace();
      if(displayed?.id!==s.id)throw Error('The presentation has changed.');
      const body=sheet?s.rows.map(r=>r.join('\t')).join('\n'):
        doc?s.rows.map(([heading,text])=>heading+'\n'+text).join('\n\n'):undefined;
      w.saveScoutArtifact(room,s.drawing?'drawing':deck?'slide':sheet?'sheet':doc?'doc':'chart',{title:s.title,presentation:s,body},'Presented',null,null,s.id);
      saved.add(s.id);save.textContent='Saved to Artifacts';
    });
    foot.append(button(s.drawing?'Download drawing':deck?'Download slides':doc?'Download text':'Download CSV',()=>download(s)),save);
    if(host())foot.append(button('Stop presenting',()=>update('stop'),'ms-stop-stage'));
    const focus=document.activeElement;
    const restore=stage.contains(focus)?focus:null;
    stage.replaceChildren(head,content,foot);expandLabel();
    if(restore){
      const match=restore.matches('.ms-slide-jump')?stage.querySelector('.ms-slide-jump'):[...stage.querySelectorAll('button')].find(b=>b.textContent===restore.textContent&&b.dataset.point===restore.dataset.point);
      match?.focus({preventScroll:true});
    }
  }
  function sync(){
    const next=current(),s=next?.stage;
    if(editor&&(!next||next.id!==owner||!editor.canPresent()))closeEditor();
    owner=next?.id;
    if(!s){
      displayed=null;revision=next?.stageRevision;
      minimize(true);stage.replaceChildren();return;
    }
    if(displayed?.id===s.id&&revision===next.stageRevision){
      const explain=stage.querySelector('.ms-explain');
      if(explain)explain.disabled=next.muted;
      return;
    }
    const first=!displayed;
    displayed=s;revision=next.stageRevision;
    render(s);
    if(first)minimize(false);
  }
  return {sync,review};
}

// A compact room visual leaves the video grid and the chat mounted. Viewing
// controls are personal. Addressing Scout changes the projection for everyone.
function createRoomVisual({tile,node,button,cmd,host,workspace,review}){
  const card=node('section','rv-card'),dock=node('div','rv-dock');
  card.hidden=dock.hidden=true;
  card.setAttribute('aria-label','Scout live visual');
  tile.append(card,dock);
  const paths={
    Minimize:'M5 12h14',Expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
    Restore:'M10 4v6H4m10-6v6h6m0 4h-6v6m-4 0v-6H4',
    Dismiss:'M6 6l12 12M6 18L18 6',Download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    'Save to Artifacts':'M5 4h14v17l-7-5-7 5z',Saved:'M4 12l5 5L20 6'
  };
  function tool(label,action){
    const b=button('',action),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');path.setAttribute('d',paths[label]);svg.append(path);
    b.title=label;b.setAttribute('aria-label',label);b.append(svg);return b;
  }
  let view,mode,expanded=false,hint,ignored,hidden=false,mini=false;
  const saved=new Set();
  const clean=v=>String(v).replace(/[\t\r\n]/g,' ').replace(/^(\s*[=+@-])/,"'$1");
  function cells(v){
    const rows=visualCells(v);
    if(v.sources){
      rows.push([],['Source','URL','Observation date','Retrieved','Status']);
      if(v.attribution)rows.push(...v.attribution.map(([key,date,indices])=>[key,indices.split(', ').map(i=>v.sources[i-1].url).join(' '),date,new Date(v.checkedAt).toISOString(),v.stale?'Last refresh failed':'Snapshot']));
      else for(const src of v.sources)rows.push([src.name,src.url,src.date||'',new Date(v.checkedAt).toISOString(),v.stale?'Last refresh failed':'Snapshot']);
    }
    return rows;
  }
  function visualCells(v){
    if(v.columns)return [v.columns,...v.rows];
    if(v.panels)return [['Metric','Label','Value','Unit'],...v.panels.flatMap(p=>p.rows.map(([k,n])=>[p.name,k,n,p.unit]))];
    if(v.blocks)return [...(v.proposed?[[v.notice]]:[]),['Stage','Type','Condition','Order','Task'],...stageProcessRows(v)];
    if(v.steps)return [['Step','Description'],...v.steps.map((x,i)=>[i+1,x])];
    return [['Type','Speaker','Discussion'],...v.items];
  }
  function download(v){
    const csv=cells(v).map(r=>r.map(x=>'"'+(typeof x==='number'?String(x):clean(x)).replaceAll('"','""')+'"').join(',')).join('\r\n');
    const a=node('a','');a.download=v.title+'.csv';a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
  }
  async function save(v){
    const owner=session,w=await workspace();
    if(owner!==session)return;
    const panel=v.panels?.[0],single=v.panels?.length===1;
    const data=single?{title:v.title,presentation:{metric:panel.name+(panel.unit?' ('+panel.unit+')':''),rows:panel.rows,style:mode}}:
      {title:v.title,body:cells(v).map(row=>row.map(x=>typeof x==='number'?x:clean(x)).join('\t')).join('\n')};
    if(single&&v.sources)data.body=cells(v).slice(panel.rows.length+2).map(row=>row.join('\t')).join('\n');
    w.saveScoutArtifact(room,single?'chart':'sheet',data,'Presented',null,null,v.id);
    saved.add(v.revision);draw();
  }
  const selections=new WeakMap();
  function plot(p,index){
    const offset=view.panels.slice(0,index).reduce((sum,x)=>sum+x.rows.length,0);
    const style=mode==='dashboard'?p.style:mode;
    const panel=node('div','rv-panel'),rows=p.rows;
    const prefix=['$','£','€'].includes(p.unit);
    const format=n=>(prefix?p.unit:'')+n.toLocaleString('en-US',{maximumSignificantDigits:12})+
      (prefix||!p.unit?'':p.unit==='%'?'%':' '+p.unit);
    const label=node('div','rv-metric'),value=node('b',''),key=node('span','');
    label.append(node('strong','',p.name),key,value);panel.append(label);
    const scroll=node('div','rv-scroll'),graph=node('div','rv-graph');
    graph.dataset.style=style;
    const low=Math.min(0,...rows.map(r=>r[1])),high=Math.max(0,...rows.map(r=>r[1]));
    const y=n=>100*(high-n)/(high-low||1);
    if(style!=='table'){
      graph.style.minWidth=rows.length*(rows.every(([k])=>k.length<=3)?32:40)+'px';
      graph.style.setProperty('--zero',y(0)+'%');
    }
    if(style==='line'){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),line=document.createElementNS(svg.namespaceURI,'polyline');
      svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
      line.setAttribute('points',rows.map(([,n],i)=>[(i+.5)*100/rows.length,y(n)].join(',')).join(' '));
      line.setAttribute('vector-effect','non-scaling-stroke');svg.append(line);graph.append(svg);
    }
    function inspect(i){
      const ref=view.attribution?.[i+offset];
      key.textContent=rows[i][0]+(p.period?' · '+p.period:'')+(ref?' ['+ref[2]+']':'');value.textContent=format(rows[i][1]);
      graph.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    }
    rows.forEach(([name,n],i)=>{
      const b=button('',()=>{selections.set(p,i);inspect(i);});b.title=name+' · '+format(n);b.setAttribute('aria-label',b.title);
      b.onfocus=b.onpointerenter=()=>inspect(i);
      const mark=node('i','');
      mark.style.top=(style==='line'?y(n):Math.min(y(0),y(n)))+'%';
      if(style==='bar')mark.style.height=Math.abs(y(n)-y(0))+'%';
      b.append(mark,node('span','',style!=='table'&&rows.length>4&&/^(January|February|March|April|May|June|July|August|September|October|November|December)$/.test(name)?name.slice(0,3):name),node('b','',format(n)));graph.append(b);
    });
    const focus=rows.findIndex(([label])=>label.toLowerCase()===view.focus?.toLowerCase());
    inspect(selections.get(p)??(focus<0?rows.length-1:focus));
    scroll.append(graph);panel.append(scroll);
    if(style!=='table')requestAnimationFrame(()=>{scroll.scrollLeft=focus<0?scroll.scrollWidth:Math.max(0,focus*40-scroll.clientWidth/2);});
    return panel;
  }
  card.addEventListener('click',event=>{
    if(expanded||card.hidden||event.defaultPrevented||event.target.closest("[data-interactive]"))return;
    const control=event.target.closest('button');
    if(control&&!control.closest('.rv-graph'))return;
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed&&card.contains(selection.anchorNode))return;
    expanded=true;
    draw();
    card.querySelector('[aria-label="Restore"]').focus({preventScroll:true});
  });
  function draw(){
    card.hidden=!view||mini||hidden;
    card.classList.toggle('rv-wide',expanded&&!card.hidden);
    // Only an explicit Expand can escape the tile's clipping and size containment.
    const parent=expanded&&!card.hidden?document.body:tile;
    if(card.parentElement!==parent)parent.append(card);
    dock.hidden=true;dock.replaceChildren();
    if(card.hidden){
      card.replaceChildren();
      if(view&&mini&&!hidden){
        dock.append(button(view.title,()=>{mini=false;draw();}),tool('Dismiss',()=>{hidden=true;draw();}));
      }else if(!view&&hint&&hint!==ignored){
        dock.append(button(hint,()=>cmd('ask',{question:hint})),tool('Dismiss',()=>{ignored=hint;draw();}));
      }
      if(dock.childElementCount){dock.prepend(node('i','ms-orb'));dock.hidden=false;}
      return;
    }
    card.classList.toggle('rv-summary',view.panels?.length>1&&!!view.sources);
    const v=view,head=node('div','rv-head'),body=node('div','rv-body'),foot=node('div','rv-foot');
    const title=node('h2','',v.title);
    head.append(node('i','ms-orb'),title,tool('Minimize',()=>{mini=true;expanded=false;draw();}),
      tool(expanded?'Restore':'Expand',()=>{expanded=!expanded;draw();}),tool('Dismiss',()=>{hidden=true;expanded=false;draw();}));
    const activity=(lookup||v.lookup)&&scoutTimeline.view(lookup||{...v.lookup,sources:v.stale?[]:v.sources});
    if(activity)body.append(activity);
    if(v.sources){
      const line=node('div','rv-sources');
      const checked=new Date(v.checkedAt);
      // Keep numbered chart keys and dated or stale evidence accessible.
      // The disclosure already owns the full list on ordinary results.
      for(const [i,src] of v.sources.entries()){
        if(!v.attribution&&!v.stale&&!src.date&&activity?.querySelector('.st-references'))continue;
        const link=node('a','',(v.attribution?'['+(i+1)+'] ':'')+src.name+' ↗');
        link.href=src.url;link.target='_blank';link.rel='noopener noreferrer';link.dataset.interactive='';
        link.title=src.url;
        line.append(link);
        if(src.date)line.append(node('span','',src.date));
      }
      const time=node('time','',(v.stale?'Refresh failed · last checked ':'Checked ')+checked.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}));
      time.dateTime=checked.toISOString();time.title=checked.toLocaleString();
      if(v.stale)time.setAttribute('role','status');
      line.append(time);
      body.append(line);
    }
    if(v.notice)body.append(node('p','rv-notice',v.notice));
    if(v.loading&&lookup){ /* The live timeline replaces the loading placeholder. */ }
    else if(v.kind==="canvas")body.append(roomBoard(v,node,button,cmd));
    else if(v.panels){
      const tabs=node('div','rv-tabs');
      for(const style of v.style==='dashboard'?['dashboard','bar','line','table']:['bar','line','table']){
        const b=button(style==='dashboard'?'Auto':style,()=>{mode=style;draw();});b.setAttribute('aria-pressed',String(mode===style));tabs.append(b);
      }
      body.append(tabs);
      const grid=node('div','rv-grid');
      grid.append(...v.panels.map(plot));body.append(grid);
    }else if(v.blocks){
      const process=node('ol','rv-process');
      for(const group of v.blocks){
        const item=node('li','');
        item.dataset.route=group.kind;
        if(group.kind!=='sequence')item.append(node('strong','',group.kind==='branch'?'Decision':'In parallel'));
        const paths=node('div','rv-paths');
        for(const path of group.paths){
          const lane=node('div','rv-lane');
          if(path.label)lane.append(node('small','',path.label+(path.parallel?' · Parallel':'')));
          for(const [i,step] of path.steps.entries()){
            if(i)lane.append(node('span','',path.parallel?'+':'↓'));
            lane.append(node('div','',step));
          }
          paths.append(lane);
        }
        item.append(paths);process.append(item);
      }
      body.append(process);
    }else if(v.steps){
      const flow=node('ol','rv-flow');
      v.steps.forEach((step,i)=>{const el=node('li','');el.append(node('small','',String(i+1).padStart(2,'0')),node('strong','',step));flow.append(el);});
      body.append(flow);
    }else{
      const list=node('ol','rv-list');
      for(const [i,[type,speaker,text]] of v.items.entries()){
        const li=node('li','');li.dataset.type=type;
        const source=v.attribution?.[i];
        li.append(node('small','',type+' · '+speaker+(source?' ['+source[2]+']':'')),node('div','',text));list.append(li);
      }
      body.append(list);
    }
    const status=v.loading?'Looking up…':v.stale?'Last result':v.style==='pending'?'Unavailable':v.example?'Waiting for details':v.proposed?'Proposal':v.sources?'Public data':v.automatic?'Auto · Meeting':'Live · Meeting';
    const badge=node('span','rv-live',status);
    badge.title=v.automatic?'Scout chose this visual from the meeting. The host can ask Scout to pause automatic visuals.':status;
    if(v.stale||v.style==='pending')badge.classList.add('rv-inactive');
    foot.append(badge);
    if(!v.example){
      const store=tool(saved.has(v.revision)?'Saved':'Save to Artifacts',()=>save(view));
      store.disabled=saved.has(v.revision);
      const file=tool('Download',()=>download(view));
      if(v.style==='board'&&!v.rows.length)store.disabled=file.disabled=true;
      if(host()&&v.style!=='board'&&expanded)foot.append(button('Make slides',()=>review({deck:true,useVisual:true,visualRevision:v.revision})));
      foot.append(file,store);
    }
    if(host())foot.append(button('Close for all',()=>cmd('close-visual',{visualId:v.id})));
    card.replaceChildren(head,body,foot);
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!card.hidden&&!document.querySelector('dialog[open]')){
      if(expanded)expanded=false;else mini=true;
      draw();
    }
  });
  let lookup;
  return state=>{
    const next=state?.visual;
    if(next?.revision===view?.revision&&hint===state?.suggestion&&lookup?.started===state?.lookup?.started){
      if(lookup){
        lookup=state.lookup;
        const host=card.querySelector('.rv-body>.scout-worklog');
        if(host)scoutTimeline.render(host,lookup);
      }
      return;
    }
    lookup=state?.lookup;
    const same=next&&next.id===view?.id;
    const scrollTop=same?card.querySelector('.rv-body')?.scrollTop:0;
    if(same&&next.style!==view.style)mode=next.style;
    if(next?.id!==view?.id){
      mode=next?.style;hidden=mini=false;
      expanded=false;
    }
    if(!state)ignored=null;
    const drawing=card.querySelector('[data-kind=board] svg');
    if(drawing&&same&&next.style==='board'){
      // Preserve pointer capture while a second participant is drawing.
      view=next;hint=state?.suggestion;
      drawing.syncStrokes(next.rows);
      for(const b of card.querySelectorAll('[aria-label="Download"],[aria-label="Save to Artifacts"]'))b.disabled=!next.rows.length;
      const store=card.querySelector('[aria-label="Saved"]');
      if(store){store.disabled=!next.rows.length;store.title='Save to Artifacts';store.setAttribute('aria-label',store.title);}
      return;
    }
    view=next;hint=state?.suggestion;draw();
    const body=card.querySelector('.rv-body');
    if(body&&scrollTop)body.scrollTop=scrollTop;
  };
}

function roomBoard(v,node,button,cmd){
  const {rows:r,style:k}=v,box=node('div','rb'),readout=node('div','rb-meta');
  box.dataset.kind=k;
  if(v.example){
    box.setAttribute('role','status');
    if(k==='pending'||v.example.endsWith('?'))box.append(node('div','rb-block',v.example));
    else box.append(node('strong','','Share data after the request, for example'),node('div','rb-block',v.example));
    return box;
  }
  const colors=['var(--ink)','var(--jade)','#f0a549','#b887ee','#ee7188','#40bbd9'];
  const color=i=>colors[i%colors.length];
  const fmt=n=>n.toLocaleString('en-US',{maximumSignificantDigits:5});
  const edit=data=>cmd('canvas-edit',{visualId:v.id,...data});
  const svg=(parent,tag,attrs,text)=>{
    const x=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [a,b] of Object.entries(attrs))x.setAttribute(a,b);
    if(text!=null)x.textContent=text;
    parent.append(x);return x;
  };
  const graph=()=>svg(box,'svg',{viewBox:'0 0 400 200',class:'rb-plot'});
  const hint=(x,text)=>{
    svg(x,'title',{},text);
    x.setAttribute('tabindex','0');
    x.onfocus=x.onpointerenter=()=>readout.textContent=text;
    if(!readout.textContent)readout.textContent=text;
  };
  const scale=(a,start,end)=>{
    const lo=Math.min(...a),hi=Math.max(...a);
    return n=>start+(end-start)*(lo===hi?.5:(n-lo)/(hi-lo));
  };
  if(k==='values'){
    for(const [name,n,u] of r){
      const row=node('div','rb-time');
      row.append(node('strong','',name),node('span','',u==='%'?fmt(n)+'%':u+fmt(n)));
      box.append(row);
    }
  }else if(k==='board'){
    const g=graph();g.dataset.interactive='';g.style.touchAction='none';
    const line=points=>svg(g,'polyline',{fill:'none',stroke:'var(--ink)','stroke-width':3,'stroke-linecap':'round','stroke-linejoin':'round',points:points.map(([x,y])=>[x*.4,y*.2].join(',')).join(' ')});
    g.syncStrokes=rows=>{
      g.querySelectorAll('[data-shared]').forEach(p=>p.remove());
      rows.forEach(([,s])=>{line(JSON.parse(s)).dataset.shared='';});
    };
    g.syncStrokes(r);
    let points,path;
    function move(e){
      if(!points||!e.isPrimary)return;
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(g.getScreenCTM().inverse());
      const clamp=x=>Math.max(0,Math.min(1000,Math.round(x)));
      points.push([clamp(p.x*2.5),clamp(p.y*5)]);
      if(points.length>80)points=points.filter((_,i)=>!(i%2));
      path?.remove();path=line(points);
    }
    g.onpointerdown=e=>{if(e.isPrimary){g.setPointerCapture(e.pointerId);points=[];move(e);}};
    g.onpointermove=move;
    g.onpointercancel=()=>{points=null;path?.remove();};
    g.onpointerup=e=>{
      if(!points||!e.isPrimary)return;
      move(e);
      const preview=path;
      path=null;
      edit({points}).catch(err=>{readout.textContent=err.message;}).finally(()=>preview?.remove());
      points=null;
    };
    readout.append(node('span','','Draw together'),button('Undo mine',()=>edit({undo:true})));
  }else if(k==='site'||k==='image'){
    const url=new URL(r[0][0]),a=node('a','','Open original ↗');
    a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.dataset.interactive='';
    const b=button('Load from '+url.hostname,()=>{
      const el=node(k==='site'?'iframe':'img','rb-media');
      el.dataset.interactive='';el.referrerPolicy='no-referrer';el.title=url.hostname;
      if(k==='site')el.setAttribute('sandbox','');
      else el.onerror=()=>el.replaceWith(node('span','','Image unavailable'));
      el.src=url.href;b.replaceWith(el);
    });
    box.append(b);readout.append(node('span','',k==='site'?'Some sites block previews':'External image'),a);
  }else if(k==='pie'||k==='donut'){
    const wrap=node('div','rb-split'),g=svg(wrap,'svg',{viewBox:'0 0 110 110'}),legend=node('div','');
    let start=0;const sum=r.reduce((a,x)=>a+x[1],0);
    r.forEach(([name,n,u],i)=>{
      const pct=n/sum*100;
      const point=(percent,radius)=>{
        const angle=percent*Math.PI/50;
        return [55+radius*Math.sin(angle),55-radius*Math.cos(angle)].join(' ');
      };
      const mid=start+pct/2,end=start+pct;
      // Two half-arcs also render a complete circle for a single category.
      const outer='M'+point(start,50)+' A50 50 0 0 1 '+point(mid,50)+' A50 50 0 0 1 '+point(end,50);
      const inner=k==='pie'?' L55 55':' L'+point(end,30)+' A30 30 0 0 0 '+point(mid,30)+' A30 30 0 0 0 '+point(start,30);
      const arc=svg(g,'path',{d:outer+inner+' Z',fill:color(i),stroke:'none'});
      const text=name+' · '+(u==='%'?fmt(n)+'%':u+fmt(n))+(v.attribution?' ['+v.attribution[i][2]+']':'');
      hint(arc,text);start+=pct;
      const item=button(name+'  '+fmt(Math.round(pct*10)/10)+'%',()=>readout.textContent=text);
      item.style.borderLeft='4px solid '+color(i);legend.append(item);
    });
    wrap.append(legend);box.append(wrap);
  }else if(['scatter','candles','math','map'].includes(k)){
    const g=graph();
    if(k==='map'){
      svg(g,'path',{d:scoutLand(),fill:'currentColor',opacity:'.22','fill-rule':'evenodd'});
      r.forEach(([name,lat,lon])=>hint(svg(g,'circle',{cx:(lon+180)/.9,cy:(90-lat)/.9,r:5,fill:'var(--ink)',stroke:'var(--raised)'}),name+' · '+lat+', '+lon));
      let zoom=1;
      for(const [t,f] of [['−',.5],['+',2]])box.append(button(t,()=>{
        zoom=Math.min(8,Math.max(1,zoom));g.style.width=zoom*100+'%';g.style.maxHeight='none';
      }));
    }else{
      const xs=r.map((a,i)=>k==='math'?a[0]:k==='scatter'?a[1]:i);
      const ys=r.flatMap(a=>a.slice(k==='scatter'?2:1));
      const X=scale(xs,35,376),Y=scale(ys,167,15);
      for(let i=0;i<5;i++){
        const y=15+i*38;
        svg(g,'path',{d:'M35 '+y+'H390',stroke:'var(--line)'});
        svg(g,'text',{x:32,y:y+4,'font-size':10,'text-anchor':'end',fill:'currentColor'},fmt(Math.max(...ys)-(Math.max(...ys)-Math.min(...ys))*i/4));
      }
      if(k==='math'){
        const d=r.map(([x,y],i)=>(!i||x-r[i-1][0]>.11||Math.abs(Y(y)-Y(r[i-1][1]))>130?'M':'L')+X(x)+' '+Y(y)).join(' ');
        svg(g,'path',{d,fill:'none',stroke:color(0),'stroke-width':2.5});
      }
      r.forEach((a,i)=>{
        const x=X(xs[i]),text=a.map((t,j)=>typeof t==='number'?(v.attribution?v.columns[j]+' ':'')+fmt(t):t).join(' · ')+
          (v.attribution?' ['+v.attribution[i][2]+']':'');
        if(k==='candles'){
          const [,o,h,l,c]=a,ink=c>=o?color(1):color(4),w=Math.min(26,230/r.length);
          svg(g,'path',{d:'M'+x+' '+Y(h)+'V'+Y(l),stroke:ink,'stroke-width':2});
          hint(svg(g,'rect',{x:x-w/2,y:Math.min(Y(o),Y(c)),width:w,height:Math.max(2,Math.abs(Y(o)-Y(c))),fill:ink}),text);
        }else hint(svg(g,'circle',{cx:x,cy:Y(a.at(-1)),r:k==='math'?4:5,fill:color(0),opacity:k==='math'?0:.9}),text);
        if(k==='candles'?i%Math.ceil(r.length/7)===0:k==='math'?i%50===0:xs[i]===Math.min(...xs)||xs[i]===Math.max(...xs))
          svg(g,'text',{x,y:187,'font-size':11,'text-anchor':'middle',fill:'currentColor'},k==='candles'?a[0]:xs[i]);
      });
    }
  }else if(k==='heat'){
    const grid=node('div','rb-heat'),shade=scale(r.flatMap(a=>a.slice(1)),10,90);
    grid.style.gridTemplateColumns='auto repeat('+(v.columns.length-1)+',minmax(28px,1fr))';
    if(v.attribution)for(const title of v.columns)grid.append(node('strong','',title));
    for(const [i,[name,...a]] of r.entries()){
      grid.append(node('strong','',name+(v.attribution?' ['+v.attribution[i][2]+']':'')));
      for(const n of a){
        const cell=node('span','',fmt(n));cell.style.background='color-mix(in srgb,var(--ink) '+shade(n)+'%,var(--control))';grid.append(cell);
      }
    }
    box.append(grid);
  }else if(k==='calendar'||k==='gantt'){
    const calendar=k==='calendar',time=s=>calendar?Number(s.slice(0,2))*60+Number(s.slice(3)):Date.parse(s);
    const data=r.map(a=>[a[0]+(calendar?' · '+a[1]:''),...a.slice(-2)]);
    const unit=calendar?0:86400000,X=scale(data.flatMap(([,s,e])=>[time(s),time(e)+unit]),0,100);
    if(v.shared){
      const text=v.shared.length?'Overlap · '+v.shared.map(([day,a,b])=>day+' '+a+' – '+b).join(', '):'No overlap in the times shared';
      box.append(node('strong','rb-overlap',text));
    }
    data.forEach(([name,s,e],i)=>{
      const row=node('div','rb-time'),track=node('div','rb-track'),bar=node('div','');
      Object.assign(bar.style,{background:color(i),marginLeft:X(time(s))+'%',width:X(time(e)+unit)-X(time(s))+'%'});
      track.append(bar);row.append(node('strong','',name),node('span','',s+' – '+e),track);box.append(row);
    });
  }else if(k==='mind'||k==='org'){
    const branch=name=>{
      const root=node('div','rb-tree'),children=node('div','');
      root.append(node('strong','',name));
      for(const [a,b] of r)if(a===name)children.append(branch(b));
      if(children.childElementCount)root.append(children);
      return root;
    };
    for(const name of new Set(r.map(a=>a[0])))if(!r.some(a=>a[1]===name))box.append(branch(name));
  }else{
    const grid=node('div','rb-grid');
    if(k==='kanban'){
      const statuses=['To do','In progress','Done'];
      statuses.forEach((s,i)=>{
        const col=node('div','rb-block');col.append(node('strong','',s));
        for(const [status,task] of r)if(status===s){
          const b=button(task+' →',()=>edit({task,from:s,to:statuses[(i+1)%3]}));
          b.title='Move to '+statuses[(i+1)%3];col.append(b);
        }
        grid.append(col);
      });
    }else r.forEach(([name,...a],i)=>{
      const block=node('div','rb-block');block.style.borderTop='3px solid '+color(i);
      block.append(node('strong','',name));
      if(k==='kpi'){
        const amount=a[0].toLocaleString('en-US',{maximumFractionDigits:10});
        const el=node('b','',a[1]==='%'?amount+'%':a[1]+amount);
        if(el.textContent.length>11)el.dataset.long='';
        block.append(el);
      }
      else a.forEach(t=>block.append(node('span','',t)));
      grid.append(block);
    });
    box.append(grid);
  }
  if(readout.childNodes.length)box.append(readout);
  return box;
}

// Natural Earth public domain land, via world-atlas 2.0.2, rounded at 400x200.
function scoutLand(){return 'M134,189 133,189 133,190 131,190 128,190 127,190 127,189 126,189 129,189 131,189 132,189 133,188 134,189ZM23,188 21,188 20,188 19,188 18,187 19,187 21,187 22,187 23,188ZM150,187 151,187 152,188 152,189 150,189 148,190 146,190 144,190 141,190 140,190 140,189 142,189 143,188 144,188 145,188 145,187 146,187 148,186 150,187ZM65,182 67,182 68,182 67,182 66,182 65,182 64,182 64,181 65,182ZM60,182 62,182 60,182 59,182 59,181 60,182ZM90,180 91,180 92,180 93,181 92,180 91,181 90,180 88,181 87,180 86,180 87,180 88,180 90,180ZM124,179 124,180 122,180 121,181 120,181 120,180 119,180 118,180 117,180 118,179 119,179 120,179 120,178 120,177 121,177 122,177 123,177 123,178 124,178 124,179ZM0,194 1,193 3,194 4,194 4,193 5,193 6,194 8,193 11,193 12,193 13,194 14,194 18,194 20,195 24,195 28,195 32,195 35,195 38,195 41,194 37,194 33,194 32,193 29,193 30,192 30,191 28,191 27,190 26,190 28,190 31,190 33,190 35,190 36,190 37,189 35,189 34,188 32,188 30,188 27,188 27,187 25,187 24,187 24,185 25,186 26,186 27,186 29,186 30,186 32,186 33,186 35,185 36,185 38,185 37,184 38,184 39,184 40,184 41,184 43,183 44,183 46,183 47,183 48,183 50,183 51,183 53,183 55,183 56,183 58,183 59,183 61,183 62,183 64,183 65,183 67,183 68,182 69,182 71,182 72,182 73,182 74,182 75,183 76,183 78,183 79,183 80,184 82,183 83,183 85,183 87,183 88,184 89,183 88,183 87,182 86,182 85,182 85,181 86,181 87,181 89,181 90,181 91,181 91,182 93,182 94,182 96,181 97,181 98,182 100,181 101,181 102,181 103,181 104,181 105,182 107,182 108,182 109,182 110,182 111,181 112,182 113,182 115,182 117,182 118,182 119,182 120,181 122,181 123,181 124,181 125,181 125,180 125,179 124,178 124,177 125,176 125,175 125,174 126,174 127,174 127,173 128,173 129,172 130,172 131,172 132,171 133,171 134,171 135,170 136,170 136,171 135,171 134,172 134,171 133,171 132,172 131,172 130,173 131,174 130,174 129,174 128,175 127,175 127,176 128,176 129,177 130,177 130,178 131,178 131,179 132,179 132,180 132,181 133,181 132,182 131,183 130,183 129,183 128,184 127,184 125,184 124,184 122,185 120,185 118,185 116,185 114,185 115,186 116,186 117,186 118,187 117,187 115,187 113,187 113,188 115,188 115,189 116,189 119,189 121,190 122,190 124,190 127,191 130,191 132,191 134,192 135,192 137,192 138,192 140,191 143,191 145,191 147,191 150,191 152,191 153,191 155,190 158,190 160,190 162,190 164,190 167,190 168,189 167,189 167,188 165,188 163,188 160,188 160,187 161,187 162,187 164,186 166,186 167,186 168,185 169,185 171,185 172,185 173,185 175,185 176,184 178,184 179,184 181,183 182,183 183,183 183,182 182,182 183,181 184,181 185,181 186,180 187,180 188,179 189,179 190,179 190,180 192,180 192,179 194,179 195,179 197,179 198,179 199,179 200,180 201,179 202,179 203,179 205,179 206,178 207,178 208,178 209,178 211,178 212,179 213,178 214,178 215,178 216,178 217,178 218,178 219,178 220,178 221,178 223,178 224,178 225,179 226,178 228,178 229,178 230,178 231,178 232,178 233,178 234,178 236,177 237,176 238,176 239,176 239,177 240,177 241,177 242,177 243,178 244,177 245,177 247,176 248,176 249,176 250,176 251,175 252,175 253,175 254,175 255,175 256,174 257,174 258,174 258,173 260,173 261,173 262,173 263,173 264,174 265,174 265,175 267,175 268,176 269,176 270,175 271,175 272,175 273,175 274,175 275,175 277,175 277,177 276,178 275,178 275,179 277,179 276,179 275,180 276,180 278,180 279,180 280,180 280,179 281,179 281,178 282,178 283,178 284,177 285,177 286,177 287,177 287,176 288,176 289,176 290,175 291,175 292,175 293,175 294,175 295,175 296,175 297,174 298,174 299,174 300,175 301,175 302,175 303,175 304,175 305,175 306,175 307,175 309,175 310,175 311,175 312,174 313,174 314,173 315,173 316,173 317,174 318,174 319,174 320,174 321,174 322,174 323,174 324,173 325,173 326,173 327,173 328,174 330,174 332,175 333,175 334,175 335,174 336,174 337,174 338,174 339,174 340,174 341,174 342,174 343,174 344,174 345,174 346,174 348,174 349,174 350,174 350,173 351,173 351,174 352,174 353,174 354,174 355,174 356,174 358,174 359,174 360,174 362,174 362,175 363,175 364,176 365,176 367,176 368,176 369,177 371,177 371,176 372,176 373,177 374,177 376,177 377,177 377,178 379,178 380,178 381,179 382,179 383,179 385,179 386,179 387,179 388,179 389,179 390,180 389,181 388,182 387,182 386,182 385,183 384,183 383,183 382,184 382,185 382,186 383,186 383,187 385,187 386,188 384,188 382,188 380,188 379,189 378,190 379,190 380,191 381,191 382,192 383,192 385,192 388,193 391,193 392,193 392,194 396,194 398,194 0,194ZM125,160 126,161 128,161 127,161 126,161 125,161 124,162 123,162 122,161 121,161 120,161 119,160 117,159 118,159 120,160 121,160 122,160 122,159 123,158 124,158 124,159 125,160ZM135,157 136,157 136,158 134,158 133,158 132,158 133,157 134,157 135,157ZM278,155 276,155 277,154 278,155ZM362,145 363,146 364,145 365,145 365,147 364,147 364,148 363,148 362,148 362,147 361,147 361,146 361,145 362,145ZM392,145 392,146 393,145 394,146 393,147 392,148 392,149 391,149 390,150 390,151 389,152 388,152 387,152 386,151 385,151 386,150 387,149 388,149 389,148 390,147 391,146 392,145ZM394,140 395,141 396,142 397,142 398,142 398,143 398,144 397,143 397,144 397,145 396,145 396,146 395,146 394,146 395,145 394,144 393,144 393,143 394,143 394,142 394,141 393,140 392,139 392,138 393,139 394,139 394,140ZM386,125 385,125 384,124 383,123 382,123 382,122 383,122 383,123 384,123 385,124 386,125ZM398,119 399,120 398,120 397,120 397,119 398,119ZM0,118 399,119 398,118 399,118 0,118 0,118ZM386,117 385,117 385,116 386,117ZM256,115 256,116 256,117 256,118 255,117 255,118 255,119 255,120 254,121 254,123 253,125 253,126 252,128 251,128 250,128 249,128 249,127 249,126 248,125 248,124 249,124 249,123 249,122 249,121 249,120 249,119 249,118 250,118 251,118 252,117 253,116 253,115 254,115 254,114 255,113 255,114 256,115ZM360,115 360,116 361,116 362,117 361,117 362,118 362,119 362,120 363,121 364,122 365,122 365,123 366,124 366,125 367,125 368,126 368,127 369,127 370,128 370,129 370,130 371,131 371,132 370,133 370,134 370,135 369,136 369,137 368,138 367,139 367,140 367,141 367,142 366,142 365,142 364,142 363,143 362,143 361,143 361,142 360,143 359,143 358,143 357,143 356,142 355,141 355,140 353,140 354,139 354,138 353,139 352,139 353,139 353,138 353,137 352,138 351,139 350,138 350,137 349,136 348,136 347,136 346,135 344,135 342,135 341,136 340,136 339,136 338,137 337,138 336,138 335,138 334,138 333,138 332,138 332,139 331,139 330,139 328,138 328,137 329,137 329,136 329,135 328,134 328,133 327,132 327,131 327,130 326,129 326,128 327,129 326,128 326,127 326,126 326,125 327,124 327,125 327,124 328,124 329,123 330,123 331,123 332,123 332,122 333,122 334,122 335,121 336,120 336,119 337,118 337,119 338,119 337,118 338,118 338,117 339,117 339,116 340,116 341,116 341,115 342,116 343,117 344,117 344,116 344,115 345,115 345,114 346,114 347,113 346,113 347,112 348,113 349,113 350,113 350,114 351,113 352,113 352,114 351,115 351,116 350,116 351,117 352,118 353,118 354,119 355,119 356,120 357,119 357,118 357,117 357,116 357,115 357,114 358,114 357,114 358,113 358,112 359,112 359,113 359,114 360,115ZM334,111 332,111 333,110 334,111ZM379,111 378,111 377,111 377,110 378,110 379,111ZM380,111 379,111 379,110 378,109 379,109 379,110 380,111ZM338,111 337,112 337,111 338,110 339,110 340,109 341,109 341,110 340,110 339,110 338,111ZM331,109 332,109 332,110 331,110 330,110 330,109 331,109ZM337,109 336,110 335,110 333,110 333,109 334,109 335,109 336,109 337,109ZM378,109 377,109 376,109 376,108 377,109 378,109ZM375,108 374,108 374,107 375,108ZM321,108 323,108 323,107 325,108 326,108 327,109 329,109 327,110 326,109 325,109 324,109 323,109 322,109 321,108 320,109 318,108 317,108 318,107 319,107 320,107 321,107 321,108ZM350,107 349,108 349,107 349,106 350,106 350,107ZM373,108 372,107 372,106 373,107 373,108ZM369,106 368,106 368,107 367,107 366,107 365,107 365,106 366,106 367,106 368,106 368,105 369,105 369,106ZM341,104 340,104 341,103 341,104ZM345,103 345,104 344,104 343,104 342,104 342,103 344,103 345,103ZM370,105 369,104 368,103 367,103 368,103 369,103 369,104 370,104 370,105ZM349,101 349,103 351,104 351,103 353,102 354,102 355,102 355,103 357,103 359,104 361,104 361,105 362,105 362,106 364,107 363,107 364,108 365,109 365,110 366,110 366,111 367,111 366,111 368,111 367,112 366,112 365,111 364,111 363,111 363,110 362,109 361,108 360,109 359,109 359,110 358,110 357,110 356,109 355,109 354,109 353,109 353,108 354,108 354,107 353,106 351,105 350,105 349,104 348,104 348,105 348,104 347,103 348,103 349,103 349,102 347,102 346,102 345,102 345,101 347,101 347,100 349,101ZM339,98 338,100 337,100 336,100 335,100 334,100 333,101 334,102 335,101 337,101 336,101 336,102 335,102 336,104 337,105 337,106 336,106 336,105 335,105 334,104 334,103 334,105 334,106 333,106 333,105 333,104 332,104 332,103 332,102 333,102 333,100 333,99 334,99 335,99 337,99 338,99 339,98ZM343,99 343,100 342,100 343,101 342,101 342,100 342,99 342,98 343,98 343,99ZM318,107 316,107 315,106 314,105 314,104 313,103 312,102 311,101 310,100 310,99 310,98 309,97 308,96 307,96 306,94 307,94 308,94 309,95 310,96 311,96 312,98 313,98 314,98 315,99 315,100 315,101 316,101 316,102 317,103 318,103 318,105 318,107ZM331,98 332,99 331,99 331,100 331,101 330,102 329,103 329,104 328,105 327,104 326,104 326,103 325,104 324,103 323,103 322,103 322,102 322,101 321,101 321,100 321,99 322,98 323,98 324,98 324,97 326,97 326,96 327,95 328,94 329,93 330,92 331,93 331,94 332,94 332,95 331,95 330,96 331,97 331,98ZM340,91 341,91 341,92 340,93 340,92 339,92 340,93 339,94 338,93 338,92 337,91 337,92 336,92 335,92 336,91 337,91 337,90 338,91 339,90 339,89 340,90 340,91ZM290,93 289,93 289,92 289,91 289,89 290,90 291,92 291,93 290,93ZM132,89 131,89 131,88 132,88 132,89ZM338,89 337,89 337,90 336,89 337,88 337,89 338,88 338,89ZM332,90 330,91 331,90 332,89 332,88 333,87 333,88 332,89 332,90ZM335,87 336,87 337,87 337,88 336,88 336,87 335,87ZM339,86 340,88 339,87 339,88 339,89 339,88 338,88 338,87 339,87 338,86 339,86ZM335,85 335,86 334,86 334,85 335,85ZM335,79 335,80 336,79 336,80 336,81 336,82 335,82 335,83 335,84 336,84 338,85 338,86 337,86 337,85 336,85 335,85 334,85 334,84 333,83 333,82 334,82 334,80 334,79 335,79ZM127,80 126,80 125,80 125,79 126,79 127,80ZM115,80 114,80 113,80 113,79 114,79 115,80ZM119,78 120,78 121,78 122,78 122,79 123,79 124,79 124,80 123,80 122,80 121,80 120,80 119,80 118,80 117,80 117,79 118,79 119,80 120,79 119,79 119,78 118,78 119,78ZM323,79 322,80 321,79 321,78 322,78 323,78 323,79ZM27,79 27,78 27,77 27,78 28,78 28,79 27,79ZM26,76 26,77 25,77 25,76 26,76ZM23,76 22,75 23,75 23,76ZM111,75 112,75 113,75 114,76 115,76 116,77 117,77 118,77 117,78 116,78 115,78 114,78 114,77 113,77 113,76 112,76 111,76 109,75 108,75 107,75 107,76 106,76 106,75 107,75 107,74 108,74 109,74 110,74 111,75ZM114,74 113,73 113,72 114,73 114,74ZM335,75 334,76 334,75 333,74 334,73 335,72 336,72 335,73 335,75ZM114,70 112,71 112,70 113,70 114,70ZM350,62 349,63 348,63 348,64 347,63 348,62 349,62 350,62ZM238,60 238,61 237,62 236,61 237,61 238,60ZM226,60 227,61 228,61 229,61 227,61 226,61 226,60ZM217,58 217,59 216,59 215,59 214,58 215,58 216,58 217,58ZM210,54 211,55 211,56 210,56 210,57 209,56 209,55 209,54 210,55 210,54ZM357,59 356,60 356,61 354,61 352,62 351,63 350,62 348,62 347,62 346,62 347,63 346,65 345,66 345,65 345,64 344,64 344,63 345,63 345,62 347,61 350,60 351,61 352,59 353,59 354,58 355,58 356,56 355,55 356,54 357,54 358,56 357,58 357,59ZM211,53 210,54 209,53 210,53 210,52 211,53ZM360,51 361,51 362,52 360,52 359,53 357,53 357,54 356,54 355,53 356,52 357,52 357,50 358,49 359,51 360,51ZM129,48 130,48 131,48 131,49 130,49 129,48 128,48 129,48ZM131,45 129,45 128,45 129,44 130,45 131,45ZM63,46 62,46 60,46 60,45 59,45 58,44 57,44 59,44 60,44 61,45 62,45 63,46ZM138,44 137,45 138,44 138,45 139,45 141,45 140,46 141,46 142,47 141,48 140,48 140,47 138,48 139,47 137,47 136,47 134,47 135,46 134,46 135,45 136,44 137,43 138,43 138,44ZM53,40 54,40 53,41 54,42 53,42 53,41 52,41 52,40 53,40ZM360,44 361,46 359,45 358,47 359,48 359,49 359,48 358,49 358,48 358,47 358,46 358,45 358,43 357,42 357,41 358,40 359,40 359,41 359,42 360,44ZM192,42 190,43 189,42 190,41 189,40 191,39 192,39 193,39 194,39 193,40 193,41 192,42ZM214,38 213,39 212,38 214,38ZM30,37 29,37 28,37 28,36 29,36 30,36 31,36 30,37ZM197,35 195,36 197,36 198,36 198,37 197,38 198,38 199,39 200,39 200,41 201,41 202,41 202,42 201,42 202,43 201,44 199,44 197,44 196,44 195,44 194,44 195,43 196,43 194,43 194,42 195,42 195,41 197,41 197,40 196,39 195,39 194,39 195,38 194,38 194,39 194,37 193,37 194,36 194,35 195,35 197,35ZM16,33 15,34 15,33 14,33 15,33 16,33ZM112,31 111,32 111,31 112,31ZM109,30 108,31 107,31 108,30 109,30ZM9,29 10,29 11,29 11,30 13,30 12,30 11,30 10,30 9,30 9,29ZM105,27 106,28 106,27 107,28 108,28 109,28 109,29 110,29 111,29 110,30 108,29 107,29 105,30 105,29 103,29 104,29 104,28 105,27ZM184,26 184,27 185,28 183,28 180,29 179,29 178,29 175,29 176,28 173,28 175,28 175,27 173,27 174,26 175,26 177,27 179,26 180,27 182,26 184,26ZM116,25 114,25 115,24 116,24 117,24 117,25 116,25ZM0,23 3,24 6,25 6,26 6,25 9,26 11,27 10,27 8,27 8,28 8,29 7,29 6,28 4,28 4,27 3,27 2,27 1,27 0,27 1,27 0,28 0,28 400,28 399,28 397,28 398,29 399,30 399,31 397,31 394,31 393,31 391,32 390,33 389,33 388,33 385,34 384,33 383,34 382,33 381,34 380,35 380,36 381,36 381,38 380,38 380,39 378,40 378,41 376,41 376,42 374,43 373,41 373,38 373,37 374,36 376,35 378,34 380,33 382,32 383,30 381,31 381,32 378,33 377,31 374,32 371,34 372,34 370,35 368,35 368,34 366,34 365,34 362,34 358,34 354,37 350,39 352,39 352,40 354,40 355,40 357,41 357,42 356,43 356,44 356,46 354,48 354,49 352,50 351,51 350,52 348,52 347,52 345,53 344,53 344,54 344,55 343,55 342,56 342,57 343,57 344,58 344,59 344,60 343,61 342,61 342,62 341,62 340,61 341,60 340,59 341,59 340,58 339,58 339,57 339,56 338,56 337,56 336,56 335,57 335,56 336,55 335,55 334,55 333,56 332,56 331,56 331,57 331,58 332,58 333,59 334,58 335,58 336,58 336,59 335,59 334,60 333,60 332,61 334,62 334,63 335,64 335,65 335,66 335,67 336,67 335,68 335,69 334,70 333,71 332,73 330,74 329,75 328,75 327,75 326,75 324,76 323,76 323,77 322,77 322,76 321,76 320,76 319,77 318,78 317,79 318,80 319,81 320,82 321,83 321,85 321,87 320,88 319,88 318,89 317,90 316,90 317,89 316,88 315,88 314,86 313,86 312,86 312,85 311,85 311,86 311,88 310,89 310,90 311,90 311,91 312,92 313,93 314,93 314,94 315,95 315,96 315,97 316,98 316,99 315,99 314,98 313,97 313,96 312,96 312,95 311,94 311,93 311,92 310,91 309,91 309,90 310,89 309,88 310,87 309,87 309,85 309,84 308,82 308,81 307,82 306,83 305,82 305,81 305,80 304,78 303,78 303,77 302,76 302,75 301,75 300,76 299,76 299,75 299,76 298,76 297,76 297,77 296,78 295,78 293,80 292,80 291,81 291,82 290,82 289,82 289,83 289,85 289,86 289,87 289,88 288,89 288,90 287,90 287,91 286,91 285,90 285,89 284,87 283,86 283,84 282,82 281,80 281,79 281,77 281,76 279,77 278,77 277,75 276,74 275,73 274,72 272,72 270,72 268,72 266,72 265,72 264,71 263,70 262,70 261,71 259,70 258,69 257,69 257,68 256,67 255,67 254,66 254,67 253,67 254,67 253,67 254,68 254,69 255,69 255,70 256,70 256,71 256,72 257,71 257,72 257,73 258,73 259,73 260,73 261,72 262,72 262,71 263,71 263,72 263,73 264,73 265,74 266,74 266,75 266,76 265,77 264,77 264,78 264,79 263,79 263,80 262,80 261,80 261,81 260,81 259,81 258,82 258,83 257,83 255,84 254,84 254,85 253,84 253,85 252,85 251,85 250,86 249,86 248,86 248,85 248,84 247,83 248,83 247,83 248,82 247,81 246,80 246,79 245,78 244,77 243,76 243,75 243,74 242,73 241,72 241,71 240,70 239,69 238,69 239,68 239,67 238,68 238,69 237,69 237,68 236,67 236,68 237,69 238,71 238,72 239,72 240,73 239,74 241,75 241,76 241,77 241,78 242,79 242,80 243,80 243,81 244,82 244,83 246,84 246,85 247,85 247,86 248,86 248,87 247,87 248,87 249,88 250,88 251,88 252,88 253,88 254,87 255,87 256,87 257,87 257,88 256,89 256,90 256,91 255,92 254,94 253,95 252,97 251,98 249,99 248,100 247,101 246,102 245,102 245,103 245,104 244,104 244,105 243,107 244,108 244,109 244,110 244,111 245,111 245,112 245,113 245,114 245,116 245,117 245,118 244,119 243,119 242,120 240,121 239,122 239,123 239,124 239,125 240,125 239,126 240,126 239,127 238,128 237,128 236,129 237,129 236,130 236,131 236,132 235,133 234,133 234,134 233,135 232,136 231,136 231,137 229,137 229,138 228,138 227,138 226,138 225,138 224,138 223,138 222,139 221,138 220,138 220,137 220,136 220,135 220,134 219,133 218,132 217,131 217,130 217,129 216,128 216,127 216,125 215,124 215,123 214,122 214,121 213,120 213,119 213,118 213,117 214,116 214,115 215,114 215,113 215,112 215,111 214,110 215,110 214,108 214,107 214,106 213,106 212,104 211,103 210,102 210,101 210,100 211,99 210,99 211,97 210,96 210,95 209,95 208,95 207,95 206,95 206,94 205,93 204,93 203,93 202,93 201,93 199,94 198,95 197,94 196,94 195,94 194,94 193,95 192,95 191,95 190,95 189,94 188,93 187,92 186,92 186,91 185,91 185,90 185,89 184,89 184,88 183,88 183,87 182,87 182,86 181,86 181,85 181,84 180,84 181,83 182,82 182,81 182,80 182,79 182,78 182,77 181,77 181,76 182,75 182,74 183,73 184,72 184,71 185,70 185,69 186,69 187,69 188,68 189,67 189,65 190,64 190,63 191,63 192,62 193,61 193,60 194,60 195,61 196,61 197,61 198,61 199,60 200,60 201,60 202,59 204,59 205,59 206,59 207,59 208,59 209,59 211,58 211,59 212,59 212,60 212,61 211,62 212,62 212,63 213,63 214,64 215,63 215,64 217,64 217,65 218,65 220,66 221,66 222,66 222,65 222,64 223,64 224,64 225,64 226,64 227,64 228,65 229,65 231,65 232,66 233,65 234,65 235,65 236,66 236,65 237,66 238,66 238,65 239,64 239,63 239,62 240,62 240,61 240,60 240,59 239,59 238,60 236,60 235,59 234,59 234,60 233,60 232,59 231,59 230,58 229,58 230,57 229,56 230,55 232,55 232,54 235,54 236,54 237,53 239,53 241,54 243,55 244,54 245,54 246,54 246,53 245,52 244,52 243,51 242,50 241,50 242,50 242,49 242,48 243,48 243,47 242,48 241,48 240,48 239,49 239,50 241,49 240,50 239,50 238,51 237,50 236,50 236,49 237,49 235,49 235,48 234,48 234,49 233,50 232,50 232,51 231,52 231,53 231,54 232,54 231,54 230,55 229,55 228,55 226,55 227,55 227,56 226,56 225,55 225,56 226,56 226,57 227,58 226,58 225,59 226,60 225,60 224,59 224,58 223,57 222,56 222,55 221,55 222,54 222,53 221,53 220,53 219,52 218,52 217,51 217,50 216,50 215,50 215,49 214,50 214,51 215,52 216,52 217,53 218,53 218,54 219,54 219,55 220,55 221,55 220,56 220,55 219,55 218,56 219,56 219,57 218,57 218,58 217,58 218,57 217,56 217,55 216,55 215,54 214,54 213,54 212,53 212,52 211,51 210,51 209,51 208,51 207,52 205,52 203,52 203,53 202,54 201,54 201,55 200,55 200,56 200,57 199,57 199,58 198,58 198,59 196,59 195,59 194,60 193,60 193,59 192,59 191,59 190,59 190,58 190,57 189,57 190,56 190,55 190,54 190,53 190,52 191,51 192,52 194,52 195,52 196,52 198,52 198,51 199,49 198,48 197,47 195,47 195,46 196,46 198,46 198,45 199,45 201,44 202,43 203,43 204,43 205,41 207,41 208,41 208,40 209,40 209,41 210,40 209,39 209,38 209,37 210,36 211,36 212,36 211,37 212,37 212,38 211,38 211,39 212,40 213,40 214,39 215,40 216,40 218,39 220,39 221,39 221,40 222,40 222,39 224,39 223,38 223,37 224,36 225,36 226,37 227,37 227,36 227,35 226,35 226,34 227,34 229,34 230,34 231,34 232,33 231,33 229,33 227,33 225,34 225,33 224,33 224,31 223,30 224,30 225,29 227,28 228,28 228,27 227,27 225,27 224,28 222,29 220,30 219,32 220,33 221,33 220,34 219,35 218,37 218,38 216,38 214,38 214,37 213,36 212,35 212,34 209,35 208,35 206,35 206,34 206,31 207,30 210,29 212,28 214,27 216,25 218,24 221,22 224,22 226,22 227,21 229,21 231,21 235,22 233,22 235,23 236,22 238,23 241,23 245,25 246,25 246,26 244,26 243,27 238,26 237,26 239,27 239,28 240,29 241,29 241,28 244,28 245,28 244,27 247,26 248,26 249,27 249,26 249,25 249,24 248,24 251,24 252,25 251,25 251,26 253,26 253,25 256,24 260,23 261,24 259,24 261,24 262,24 264,24 265,23 267,24 268,23 267,23 267,22 271,23 272,23 276,24 277,24 276,23 274,23 275,22 274,21 276,20 277,19 278,19 281,19 281,20 280,21 281,21 281,22 281,23 282,24 281,25 279,26 280,26 281,26 282,26 282,25 283,25 283,24 283,23 282,23 283,22 281,21 283,20 283,19 284,19 284,20 284,21 285,21 284,20 286,20 289,20 291,20 290,19 289,18 291,18 294,18 296,18 296,17 297,17 298,17 300,16 303,16 304,16 307,15 307,16 310,15 312,15 313,14 316,14 318,14 316,14 319,14 319,15 320,15 323,15 326,15 327,16 325,17 322,17 322,18 323,18 325,18 326,18 326,19 327,18 328,18 332,18 332,19 337,19 337,18 339,18 341,18 343,19 343,20 344,21 346,21 347,20 349,21 351,20 353,21 354,20 355,21 355,20 356,19 366,20 367,20 370,21 374,21 377,21 378,22 377,23 379,23 380,23 382,23 384,23 386,23 388,24 390,23 389,23 389,22 393,22 395,22 398,23 0,23ZM255,54 255,55 256,55 255,55 255,56 255,57 254,57 255,58 256,58 256,59 258,59 260,59 260,58 260,57 259,56 259,55 260,55 261,54 260,54 260,53 259,53 259,54 258,54 258,53 259,53 258,52 257,52 257,51 256,51 256,50 257,51 257,50 258,50 259,50 259,49 259,48 258,48 257,48 256,48 255,48 254,49 253,49 252,50 253,51 253,52 254,54 255,54ZM94,23 93,24 92,23 91,23 89,23 90,23 91,22 92,22 93,23 94,23ZM0,21 400,21 399,21 0,21ZM0,21 0,20 1,20 3,21 1,21 0,21ZM99,23 99,24 101,23 102,24 102,25 103,25 104,25 105,24 105,22 107,22 108,23 110,23 110,24 109,24 110,25 107,26 106,26 105,26 104,27 103,28 102,29 100,29 99,29 99,30 98,30 96,31 95,32 95,33 95,35 96,35 97,36 97,37 99,36 101,37 102,37 103,38 104,38 106,39 107,39 109,39 108,40 109,41 110,42 111,43 112,43 113,42 112,40 111,39 113,39 114,38 115,37 115,36 114,35 113,35 114,33 114,32 113,31 114,30 116,31 117,31 118,31 119,31 120,32 121,32 123,32 123,33 123,34 124,35 125,35 126,35 128,33 129,34 131,35 132,37 131,37 133,38 134,39 136,39 137,40 138,40 138,41 138,42 137,42 137,43 135,43 133,44 131,44 129,44 127,44 126,44 125,45 124,45 122,47 121,48 122,48 124,46 126,45 128,45 129,46 128,47 128,48 128,49 130,49 132,49 133,48 133,49 134,49 132,50 130,50 129,51 127,52 126,51 128,50 127,50 125,50 126,50 124,51 123,51 122,51 121,52 121,53 122,54 122,53 122,54 121,54 120,54 119,54 118,55 120,54 120,55 119,55 118,55 117,55 118,55 118,56 117,57 117,56 116,56 116,57 117,57 116,58 116,59 116,58 115,57 115,58 114,58 115,58 115,59 116,59 116,60 115,61 114,62 113,62 112,63 111,64 110,64 110,65 109,66 110,67 110,68 111,68 111,69 111,70 111,71 111,72 110,72 109,71 109,70 108,69 108,68 107,67 105,67 105,66 104,66 103,66 102,66 101,66 100,66 101,67 101,68 100,67 100,68 99,68 98,67 97,67 96,67 95,67 94,68 93,69 92,69 92,70 92,71 92,72 91,73 91,75 91,76 92,76 92,77 93,78 93,79 95,79 95,80 96,80 97,79 98,79 99,79 99,78 99,77 100,77 100,76 102,76 103,76 104,76 104,77 103,77 103,78 103,79 102,80 102,79 102,80 102,81 102,82 101,82 102,83 102,82 102,83 102,82 103,82 104,82 105,82 106,82 107,83 108,83 107,84 108,84 107,84 107,85 107,86 107,87 107,88 108,89 109,90 110,90 111,90 112,89 113,90 114,90 115,90 116,90 116,89 116,88 117,88 118,87 118,88 119,87 120,87 120,86 121,86 121,87 120,87 120,88 120,89 120,90 121,90 121,89 121,88 122,87 122,86 123,87 124,88 125,88 126,88 127,89 128,89 129,88 130,88 131,88 130,88 131,89 132,89 132,90 133,90 134,91 135,92 136,93 137,93 138,94 138,93 139,93 140,94 141,94 142,95 143,95 143,96 144,98 145,99 144,100 146,100 146,101 147,101 148,101 150,102 151,102 150,103 152,103 154,103 156,103 157,104 159,105 159,106 160,106 161,106 161,107 161,108 161,110 160,111 159,112 158,114 157,114 157,115 157,117 156,119 156,120 156,122 155,123 155,124 154,125 153,126 152,126 150,126 148,127 147,128 146,129 146,130 146,131 146,132 145,132 144,134 143,135 142,136 141,137 141,138 140,138 139,139 138,139 137,138 136,138 135,138 136,139 136,140 137,140 137,141 136,142 134,143 132,143 131,143 131,144 131,145 130,146 129,146 128,145 128,146 128,147 129,147 128,148 127,149 127,150 126,150 125,151 126,152 127,152 127,153 125,154 125,155 124,156 123,156 124,158 123,158 122,158 121,159 121,160 119,159 118,159 117,158 116,157 117,157 116,156 116,154 116,153 118,152 116,152 117,151 117,149 119,149 119,147 118,147 118,148 117,148 118,146 118,144 119,144 118,143 118,141 119,141 119,139 120,138 121,136 120,134 121,133 121,132 121,131 121,129 122,126 122,124 122,122 122,120 121,120 121,119 118,118 116,117 116,116 115,115 114,114 113,112 112,109 111,108 111,107 110,107 110,106 110,105 110,104 111,104 111,103 111,102 111,103 110,102 110,101 111,100 111,99 112,99 112,98 113,98 113,97 114,96 114,95 114,94 114,93 113,92 113,91 113,90 112,90 111,90 111,91 111,92 110,92 110,91 110,92 109,91 108,91 107,91 107,90 106,89 105,89 105,88 104,87 103,86 103,85 103,86 103,85 102,85 101,85 100,85 99,85 98,84 96,83 96,82 95,82 94,82 93,82 93,83 92,82 91,82 90,82 89,81 88,81 87,80 86,80 85,80 85,79 83,79 83,78 83,77 83,76 83,75 82,75 81,74 80,73 80,72 79,72 78,71 79,71 78,70 77,70 77,69 76,69 76,68 75,68 75,67 74,66 74,65 73,65 72,65 72,66 73,66 73,67 74,68 75,69 75,70 76,70 76,71 77,72 77,73 78,73 78,74 78,75 77,74 77,73 76,73 75,73 75,72 75,71 74,70 73,70 72,69 73,69 73,68 72,67 71,66 70,65 70,64 70,63 69,63 68,63 68,62 67,62 66,62 66,61 65,60 64,58 63,58 63,57 62,56 62,55 62,54 62,53 62,52 62,51 62,49 62,48 62,47 61,46 62,46 63,47 64,48 64,47 64,46 63,46 61,44 60,44 58,44 58,43 58,42 57,41 56,40 55,40 55,39 54,39 53,38 53,37 52,36 51,35 50,35 48,35 47,35 45,34 44,34 42,33 40,33 38,33 37,32 35,33 36,33 35,33 34,34 33,34 31,34 32,33 33,32 31,33 30,33 29,34 30,35 29,35 27,36 26,36 26,37 24,37 24,38 23,38 22,38 21,38 20,39 19,39 17,40 17,39 18,39 19,39 20,38 22,38 22,37 24,37 24,36 25,36 25,35 26,35 24,35 23,35 22,35 22,34 21,35 20,35 20,34 19,33 18,34 17,33 16,33 16,32 15,32 16,31 17,30 18,30 19,30 20,29 21,29 21,28 19,28 19,29 18,28 17,28 15,28 13,27 15,27 17,26 18,26 18,27 20,27 19,26 18,25 17,25 16,24 15,24 15,23 17,23 19,23 19,22 20,22 21,22 23,21 24,21 26,21 28,21 29,21 31,21 31,22 33,22 34,22 36,22 38,22 39,22 40,22 42,22 43,23 45,23 47,23 48,23 49,23 51,23 52,23 54,22 56,22 57,22 58,22 60,23 62,22 62,23 63,23 64,22 65,22 67,23 69,23 71,24 72,23 73,24 72,25 74,25 77,25 78,24 79,25 80,25 79,24 80,24 81,24 82,24 83,24 84,24 85,24 87,25 89,25 91,25 90,24 91,24 93,24 93,25 94,24 95,24 95,23 94,23 93,22 93,21 94,20 96,20 97,21 98,22 97,23 99,23ZM73,19 75,19 77,19 78,19 79,19 80,20 80,19 81,19 82,19 83,19 84,20 84,21 86,22 88,22 88,23 86,23 87,23 86,24 84,23 82,23 81,23 79,24 76,24 74,24 73,23 72,23 71,23 70,22 72,22 74,22 75,22 73,22 71,22 69,22 68,21 71,21 69,21 67,20 68,20 69,19 72,19 73,19ZM84,18 83,19 81,18 82,18 83,18 84,18ZM115,19 114,19 113,19 112,19 111,19 110,19 110,18 111,18 113,18 115,19ZM104,19 105,19 106,19 109,18 110,19 110,20 112,20 114,19 116,20 118,20 118,21 120,20 121,21 124,22 125,22 126,23 124,24 126,24 128,25 130,26 131,26 129,28 128,27 126,26 124,26 124,27 125,28 127,28 128,30 126,30 124,29 125,30 126,31 123,31 121,30 120,30 120,29 118,29 117,28 114,29 113,28 113,27 116,27 118,27 117,27 118,26 119,25 119,24 117,24 115,23 114,22 113,22 112,22 110,23 106,22 103,22 101,22 101,21 102,21 100,21 100,20 101,19 102,18 105,18 104,19ZM88,18 90,18 92,18 91,19 93,19 93,20 91,21 90,21 89,20 86,19 88,19 87,18 88,18ZM360,19 358,19 356,19 355,18 356,18 358,18 359,18 360,19ZM96,19 95,20 94,20 93,19 93,18 94,18 95,18 97,18 99,18 98,19 96,19ZM66,21 63,21 60,20 61,19 62,18 61,17 65,17 67,18 69,18 70,18 72,18 70,19 68,19 66,20 66,21ZM367,17 366,17 364,17 362,16 363,16 365,16 367,17ZM96,17 95,17 94,17 92,17 93,16 95,16 96,16 96,17ZM361,16 360,17 356,17 354,17 352,16 353,16 354,15 357,15 361,16ZM91,15 91,16 91,17 89,17 88,17 88,16 86,16 86,15 87,15 89,15 90,15 91,15ZM80,15 80,16 81,16 82,16 83,16 82,17 78,17 75,17 74,17 73,17 76,16 71,17 69,16 71,15 72,15 75,15 77,16 79,16 77,15 78,15 79,15 80,15ZM264,21 263,22 260,21 259,21 257,21 257,20 258,20 258,19 260,18 259,18 262,17 264,16 268,15 272,15 274,15 276,15 277,15 276,15 272,16 268,16 265,17 263,19 262,20 262,21 264,21ZM95,14 96,15 98,15 99,15 100,16 101,16 102,16 104,16 106,16 108,16 110,16 111,16 111,17 109,17 108,17 104,17 102,17 100,17 97,17 97,16 96,15 93,15 92,15 93,14 95,14ZM71,14 71,15 70,15 69,15 67,15 65,16 63,15 65,15 68,14 69,14 71,14ZM96,14 95,14 93,14 95,14 96,14ZM78,14 75,14 74,14 75,13 76,13 78,13 78,14ZM227,13 225,14 223,14 224,13 223,13 225,13 226,13 227,13ZM78,13 77,13 75,13 76,12 77,12 78,13ZM94,13 92,14 91,13 90,13 90,12 92,12 94,13ZM89,13 87,13 86,13 83,13 84,13 83,12 85,12 88,12 89,13ZM317,13 310,13 313,12 314,12 317,13ZM220,11 224,12 221,13 221,14 220,14 219,15 218,15 215,14 216,14 215,13 212,12 212,11 215,11 217,11 219,11 220,11ZM228,11 230,11 229,12 226,12 222,12 222,11 221,11 219,11 223,10 224,11 225,10 228,11ZM257,11 255,11 254,11 253,11 252,11 252,10 250,10 252,10 254,10 254,11 255,10 256,10 257,10 257,11ZM311,12 309,12 306,12 304,12 303,11 301,11 304,10 307,10 309,10 311,11 311,12ZM103,11 105,12 103,12 101,13 99,13 97,13 96,12 97,12 94,12 93,11 93,10 94,10 95,10 97,10 99,10 101,11 102,11 103,11ZM124,8 127,8 129,8 131,8 129,9 126,9 125,9 127,9 125,10 123,10 121,11 119,12 118,12 115,12 116,12 115,12 116,13 115,13 113,13 113,14 111,14 112,14 113,14 113,15 110,15 108,15 104,15 103,15 101,15 100,14 102,14 102,13 103,13 106,14 104,13 102,13 103,12 105,12 104,11 103,11 106,11 107,11 109,11 107,10 103,11 101,10 100,10 98,9 100,9 101,9 103,9 105,8 106,8 108,9 108,8 110,8 112,8 115,8 116,8 119,8 121,8 124,8ZM170,7 177,8 175,9 171,9 165,9 169,9 172,9 175,9 174,10 177,9 182,9 186,9 186,10 182,10 181,11 178,11 180,11 179,12 178,12 178,14 179,14 178,15 176,15 178,15 178,16 177,16 178,17 176,18 177,18 175,19 174,19 175,19 175,20 173,19 172,20 174,20 175,21 176,21 174,22 173,21 172,21 171,22 174,22 175,22 172,23 169,24 166,24 165,24 164,25 162,26 160,27 159,27 157,27 156,27 155,28 155,29 154,29 152,30 153,31 152,32 152,33 150,33 149,32 146,32 145,32 145,31 143,29 142,29 142,28 140,27 141,26 140,25 141,24 143,24 143,23 143,22 142,23 141,23 139,23 139,22 140,21 141,21 143,22 141,21 140,21 139,21 138,20 139,19 138,18 136,17 135,17 135,16 132,15 130,15 127,15 124,15 123,15 121,14 124,14 126,14 121,14 119,13 123,12 127,12 127,11 124,11 125,11 129,10 131,10 130,9 133,9 136,9 140,9 141,9 144,8 147,9 148,9 151,9 148,9 148,8 152,8 156,8 157,7 161,7 170,7Z';}

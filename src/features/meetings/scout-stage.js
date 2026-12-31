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
function createScoutStage({node,button,notify,toast,host,workspace,cmd,current}){
  const container=document.querySelector('.meeting-video');
  const stage=node('section','ms-stage'),compact=button('Show presentation',()=>minimize(false),'ms-restore');
  stage.setAttribute('aria-label','Scout presentation');
  stage.hidden=compact.hidden=true;
  byId('tiles').after(stage,compact);
  const format=n=>n.toLocaleString('en-US',{maximumSignificantDigits:15});
  const saved=new Set();
  let editor,displayed,revision,owner;
  function closeEditor(){
    editor?.close();editor?.remove();editor=null;
  }
  function minimize(hide){
    if(hide||!displayed){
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
  async function expand(){
    if(document.fullscreenElement===stage)await document.exitFullscreen();
    else if(stage.classList.contains('ms-expanded'))stage.classList.remove('ms-expanded');
    else{
      try{await stage.requestFullscreen();}
      catch{stage.classList.add('ms-expanded');}
    }
    expandLabel();
  }
  function review({deck=false,command='',body='',title='',metric='',spoken=false,existing}={}){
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
    mode.value=deck?'slides':'dashboard';
    const name=field('Presentation title');name.maxLength=120;
    const axes=node('div','ms-stage-fields');axes.hidden=true;d.append(axes);
    const category=field('Labels','select',axes),measure=field('Values','select',axes);
    const config=node('div','ms-stage-fields');d.append(config);
    const unit=field('Measure','input',config),style=field('View','select',config);
    unit.maxLength=64;
    for(const k of ['bar','line','table'])style.add(new Option(k[0].toUpperCase()+k.slice(1),k));
    style.value=existing?.style||(/\bline\b/i.test(command)?'line':'bar');
    const hint=node('p','ms-hint');d.append(hint);
    const input=field('Content','textarea');input.rows=7;input.spellcheck=false;
    const speak=field('Explain aloud to everyone');speak.type='checkbox';speak.checked=existing?.narrate??true;
    speak.parentElement.className='ms-stage-speak';
    const status=node('div','ms-stage-error');status.setAttribute('role','alert');d.append(status);
    const quarter=/\bthis quarter\b/i.test(command);
    const sales=/\b(?:sales|revenue)\b/i.test(command);
    const valid=()=>editor===d&&host()&&current()?.id===sessionId&&
      (!spoken||current().sharing.includes(session.id)&&state().audio);
    d.canPresent=valid;
    let w,table;
    const serialize=rows=>deck?rows.map(([t,b])=>[t,b].filter(Boolean).join('\n')).join('\n---\n'):
      rows.map(([t,v])=>String(t??'').replace(/[\r\n\t]/g,' ')+'\t'+v).join('\n');
    function error(e){status.textContent=e.message;}
    function importTable(){
      input.value='';status.textContent='';
      try{
        if(category.value===measure.value)throw Error('Choose two different columns.');
        const x=+category.value,y=+measure.value;
        unit.value=table.columns[y];
        const rows=quarter?stageQuarter(table.rows,x,y):table.rows.map(r=>[r[x],stageNumber(r[y])]);
        if(!rows.length||rows.length>100)throw Error('Select or paste 1–100 rows for the dashboard.');
        if(rows.some(r=>!String(r[0]??'').trim()))throw Error('Add a label to every source row.');
        input.value=serialize(rows);
      }catch(e){error(e);}
    }
    category.onchange=measure.onchange=importTable;
    function load(){
      axes.hidden=true;input.value='';status.textContent='';
      name.value=title||(sales?(quarter?'This quarter’s sales':'Sales'):deck?'Meeting slides':'Meeting dashboard');
      unit.value=metric||(sales?'Sales':'Value');
      if(source.value==='manual')return;
      if(source.value==='draft'){
        input.value=existing?serialize(existing.rows):deck?serialize([[name.value,''],
          ...body.split('\n').filter(Boolean).map((line,i)=>['Point '+(i+1),line])]):body;
        return;
      }
      if(source.value==='meeting'){
        request('participant').then(({recap})=>{
          if(!valid()||source.value!=='meeting'||!recap)return;
          const decisions=/\bdecisions?\b/i.test(command),actions=/\b(?:actions?|tasks?|next steps)\b/i.test(command);
          const sections=[];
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
        if(!quarter)name.value=source.selectedOptions[0].dataset.name;
        if(deck){input.value=serialize(table.rows);return;}
        for(const el of [category,measure]){
          el.replaceChildren();
          table.columns.forEach((v,i)=>el.add(new Option(v||'Column '+(i+1),String(i))));
        }
        const date=table.columns.findIndex(c=>/\bdate\b/i.test(c));
        const amount=table.columns.findIndex(c=>/\b(sales|revenue|amount)\b/i.test(c));
        category.selectedIndex=quarter&&date>=0?date:0;
        measure.selectedIndex=sales&&amount>=0?amount:1;
        axes.hidden=false;importTable();
      }catch(e){error(e);}
    }
    function sources(first=false){
      deck=mode.value==='slides';
      config.hidden=deck;
      hint.textContent=deck?'One title line followed by slide text. Separate slides with --- on its own line. Only text is shared.':
        'One label and value per line, separated by a tab or comma. Sheets use the first visible tab.'+(quarter?' Files are grouped by month for the current calendar quarter.':'');
      input.placeholder=deck?'Slide title\nKey point\n---\nNext slide\nDetails':'January, 1200\nFebruary, 1400';
      source.replaceChildren(new Option('Enter manually','manual'),new Option('Meeting recap','meeting'));
      if(first&&(body||existing)){source.add(new Option('Current draft','draft'));source.value='draft';}
      else if(first&&/\b(decisions?|action items?|meeting recap)\b/i.test(command))source.value='meeting';
      if(w)addFiles();
      load();
    }
    source.onchange=load;mode.onchange=()=>sources();
    function parse(){
      if(!name.value.trim()||!input.value.trim())throw Error('Choose a source or enter the title and content first.');
      if(deck)return input.value.trim().split(/\n---[ \t]*(?:\n|$)/).map(part=>{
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
        if(!e.isTrusted||!valid())throw Error('Meeting permissions changed. Review again.');
        const content={kind:mode.value,title:name.value.trim(),rows:parse(),metric:unit.value.trim(),style:style.value,narrate:speak.checked};
        await cmd('stage',{action:'start',content,revision:expected});
        if(editor===d)closeEditor();
      }catch(err){error(err);}
    },'ms-primary');
    d.append(send,button('Cancel',closeEditor,'ms-wide'));
    document.body.append(d);sources(true);d.showModal();
    function addFiles(){
      for(const f of w.meetingStageSources(deck)){
        const opt=new Option(f.type+' · '+f.name,f.id);opt.dataset.name=f.name;source.add(opt);
      }
    }
    workspace().then(win=>{
      if(!valid())return;
      w=win;addFiles();
    }).catch(()=>{if(valid())hint.append(' Workspace files unavailable. Paste content here.');});
  }
  async function download(s){
    const deck=s.kind==='slides';
    const quote=v=>typeof v==='number'?String(v):'"'+v.replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"';
    const text=deck?s.rows.map(r=>r.join('\n')).join('\n---\n'):
      [['Label',s.metric],...s.rows].map(r=>r.map(quote).join(',')).join('\r\n');
    let file=new Blob([text],{type:deck?'text/plain':'text/csv'}),extension=deck?'.txt':'.csv';
    if(deck){
      try{
        const w=await workspace();
        file=w.powerpointPackage({content:s.rows.map(([t,b],i)=>[t,b,i?'standard':'cover'])});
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
    for(const [label,value] of [['Total '+metric,format(values.reduce((a,b)=>a+b,0))],
      ['High · '+rows[values.indexOf(Math.max(...values))][0],format(Math.max(...values))],
      [metric+' · '+rows.length+(rows.length===1?' point':' points'),format(Math.min(...values))+' – '+format(Math.max(...values))]]){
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
    const deck=s.kind==='slides',expected=revision;
    const update=(action,extra)=>cmd('stage',{action,revision:expected,...extra});
    const head=node('div','ms-stage-top'),foot=node('div','ms-stage-bottom');
    const brand=node('span','ms-stage-brand','Scout · '+(deck?'Slides':'Live dashboard'));
    brand.prepend(node('i','ms-orb'));
    head.append(brand,button('Full screen',expand,'ms-expand'),button('Minimize',()=>minimize(true)));
    const content=node('div','ms-stage-content');
    const title=node('h2','',s.title);
    content.append(title);
    if(deck){
      const slide=node('article','ms-slide'),[heading,body]=s.rows[s.index];
      slide.setAttribute('aria-live','polite');
      slide.append(node('small','','Slide '+(s.index+1)+' of '+s.rows.length),node('h3','',heading),node('p','',body));
      content.append(slide);
    }else content.append(graph(s,update));
    if(host()){
      if(deck){
        for(const [label,offset] of [['Previous slide',-1],['Next slide',1]]){
          const index=s.index+offset;
          const b=button(label,()=>update('select',{index}));
          b.disabled=index<0||index>=s.rows.length;foot.append(b);
        }
      }else{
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
      w.saveScoutArtifact(room,deck?'slide':'chart',{title:s.title,presentation:s},'Created',null,null,s.id);
      saved.add(s.id);save.textContent='Saved to Artifacts';
    });
    foot.append(button(deck?'Download slides':'Download CSV',()=>download(s)),save);
    if(host())foot.append(button('Stop presenting',()=>update('stop'),'ms-stop-stage'));
    const focus=document.activeElement;
    const restore=stage.contains(focus)?focus:null;
    stage.replaceChildren(head,content,foot);expandLabel();
    if(restore){
      const match=[...stage.querySelectorAll('button')].find(b=>b.textContent===restore.textContent&&b.dataset.point===restore.dataset.point);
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
function createRoomVisual({tile,node,button,cmd,host,workspace}){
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
    if(v.panels)return [['Metric','Label','Value','Unit'],...v.panels.flatMap(p=>p.rows.map(([k,n])=>[p.name,k,n,p.unit]))];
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
    w.saveScoutArtifact(room,single?'chart':'sheet',data,'Created',null,null,v.revision);
    saved.add(v.revision);draw();
  }
  const selections=new WeakMap();
  function plot(p){
    const panel=node('div','rv-panel'),rows=p.rows;
    const format=n=>(p.unit==='%'?'':p.unit)+n.toLocaleString('en-US',{maximumSignificantDigits:12})+(p.unit==='%'?'%':'');
    const label=node('div','rv-metric'),value=node('b',''),key=node('span','');
    label.append(node('strong','',p.name),key,value);panel.append(label);
    const scroll=node('div','rv-scroll'),graph=node('div','rv-graph');
    graph.dataset.style=mode;
    const low=Math.min(0,...rows.map(r=>r[1])),high=Math.max(0,...rows.map(r=>r[1]));
    const y=n=>100*(high-n)/(high-low||1);
    if(mode!=='table'){
      graph.style.minWidth=rows.length*40+'px';
      graph.style.setProperty('--zero',y(0)+'%');
    }
    if(mode==='line'){
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),line=document.createElementNS(svg.namespaceURI,'polyline');
      svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
      line.setAttribute('points',rows.map(([,n],i)=>[(i+.5)*100/rows.length,y(n)].join(',')).join(' '));
      line.setAttribute('vector-effect','non-scaling-stroke');svg.append(line);graph.append(svg);
    }
    function inspect(i){
      key.textContent=rows[i][0];value.textContent=format(rows[i][1]);
      graph.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    }
    rows.forEach(([name,n],i)=>{
      const b=button('',()=>{selections.set(p,i);inspect(i);});b.title=name+' · '+format(n);b.setAttribute('aria-label',b.title);
      b.onfocus=b.onpointerenter=()=>inspect(i);
      const mark=node('i','');
      mark.style.top=(mode==='line'?y(n):Math.min(y(0),y(n)))+'%';
      if(mode==='bar')mark.style.height=Math.abs(y(n)-y(0))+'%';
      b.append(mark,node('span','',mode!=='table'&&rows.length>4&&/^(January|February|March|April|May|June|July|August|September|October|November|December)$/.test(name)?name.slice(0,3):name),node('b','',format(n)));graph.append(b);
    });
    const focus=rows.findIndex(([label])=>label.toLowerCase()===view.focus?.toLowerCase());
    inspect(selections.get(p)??(focus<0?rows.length-1:focus));
    scroll.append(graph);panel.append(scroll);
    if(mode!=='table')requestAnimationFrame(()=>{scroll.scrollLeft=focus<0?scroll.scrollWidth:Math.max(0,focus*40-scroll.clientWidth/2);});
    return panel;
  }
  card.addEventListener('click',event=>{
    if(expanded||card.hidden||event.defaultPrevented)return;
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
    const v=view,head=node('div','rv-head'),body=node('div','rv-body'),foot=node('div','rv-foot');
    const title=node('h2','',v.title);
    head.append(node('i','ms-orb'),title,tool('Minimize',()=>{mini=true;expanded=false;draw();}),
      tool(expanded?'Restore':'Expand',()=>{expanded=!expanded;draw();}),tool('Dismiss',()=>{hidden=true;expanded=false;draw();}));
    if(v.panels){
      const tabs=node('div','rv-tabs');
      for(const style of ['bar','line','table']){
        const b=button(style,()=>{mode=style;draw();});b.setAttribute('aria-pressed',String(mode===style));tabs.append(b);
      }
      body.append(tabs);
      const grid=node('div','rv-grid');
      grid.append(...v.panels.map(plot));body.append(grid);
    }else if(v.steps){
      const flow=node('ol','rv-flow');
      v.steps.forEach((step,i)=>{const el=node('li','');el.append(node('small','',String(i+1).padStart(2,'0')),node('strong','',step));flow.append(el);});
      body.append(flow);
    }else{
      const list=node('ol','rv-list');
      for(const [type,speaker,text] of v.items){
        const li=node('li','');li.dataset.type=type;
        li.append(node('small','',type+' · '+speaker),node('div','',text));list.append(li);
      }
      body.append(list);
    }
    foot.append(node('span','rv-live','Live · Meeting'),tool('Download',()=>download(v)));
    const store=tool(saved.has(v.revision)?'Saved':'Save to Artifacts',()=>save(v));store.disabled=saved.has(v.revision);foot.append(store);
    if(host())foot.append(button('Close for all',()=>cmd('close-visual',{visualId:v.id})));
    card.replaceChildren(head,body,foot);
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!card.hidden&&!document.querySelector('dialog[open]')){
      if(expanded)expanded=false;else mini=true;
      draw();
    }
  });
  return state=>{
    const next=state?.visual;
    if(next?.revision===view?.revision&&hint===state?.suggestion)return;
    if(next?.id!==view?.id){
      mode=next?.style;hidden=mini=false;
      expanded=false;
    }
    if(!state)ignored=null;
    view=next;hint=state?.suggestion;draw();
  };
}

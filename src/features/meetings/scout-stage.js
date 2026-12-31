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
    body.append(node('p','',page.body));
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
    let sourceVersion=0;
    function load(){
      const version=++sourceVersion;
      pages.root.hidden=true;openDeck.hidden=!deck;input.parentNode.hidden=false;
      if(deck)hint.textContent='One title line followed by slide text. Separate slides with --- on its own line. Only reviewed text and design are shared.';
      axes.hidden=true;input.value='';status.textContent='';
      name.value=title||(sales?(quarter?'This quarter’s sales':'Sales'):deck?'Meeting slides':'Meeting dashboard');
      unit.value=metric||(sales?'Sales':'Value');
      if(source.value==='manual')return;
      if(source.value==='draft'){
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
        if(deck||!quarter)name.value=source.selectedOptions[0].dataset.name;
        if(deck){usePages(table);return;}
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
        const values=deck&&!pages.root.hidden?pages.read():{rows:parse()};
        if(!name.value.trim())throw Error('Enter a presentation title.');
        const content={kind:mode.value,title:name.value.trim(),...values,metric:unit.value.trim(),style:style.value,narrate:speak.checked};
        // Previewing a page must not change the opening slide of a new deck.
        if(!existing||source.value!=='draft')delete content.index;
        await cmd('stage',{action:'start',content,revision:expected});
        if(editor===d)closeEditor();
      }catch(err){error(err);}
    },'ms-primary');
    const controls=node('div','ms-review-actions');
    controls.append(send,button('Cancel',closeEditor,'ms-wide'));d.append(controls);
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
    const text=deck?unpackDeck(s).map(p=>[p.title,p.body,p.right].filter(Boolean).join('\n')).join('\n---\n'):
      [['Label',s.metric],...s.rows].map(r=>r.map(quote).join(',')).join('\r\n');
    let file=new Blob([text],{type:deck?'text/plain':'text/csv'}),extension=deck?'.txt':'.csv';
    if(deck){
      try{
        const w=await workspace();
        file=w.powerpointPackage({content:w.meetingDeckContent(s)});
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

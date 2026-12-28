// The answer stays portable Markdown in history. Controls are rebuilt from the
// displayed data and never execute model-supplied markup or chart options.
const scoutInline=(()=>{
  function intent(prompt){
    const text=prompt.toLowerCase().replace(/\b(?:do not|don't|without|no|don’t)\s+(?:creating |create |saving |save |making |make |a |any |new )*(?:files?|documents?|spreadsheets?|sheets?)\b/g,'');
    // Distinguish a source ("plot from this workbook") from a destination
    // ("put this chart in the workbook"), including multi-step requests.
    const destination=text.replace(/\bopen tasks\b/g,'tasks').replace(/\b(?:from|using|based on|of)\s+(?:the |this |my |our |attached )*(?:data (?:in|from) (?:the |this )?)?(?:[\w.-]+\.(?:xlsx|pdf|csv)|spreadsheet|workbook|file|sheet|pdf)\b/g,'');
    if(/\b(?:apply|revise|replace|reorder|organize|copy|delete|remove|upload|import|convert|save|export|download|attach|send|publish|share|email|insert|append|write to|edit|update|rename|open|move|schedule|add to|named|called|blank|empty|dashboard|slide deck|presentation|pivot table|create_table|xlsx|docx|pptx|pdf)\b/.test(destination) ||
      /\b(?:format|change|sort)\s+(?:my|this|the|that|our|a)\b/.test(text) ||
      /\b(?:create|make|build|generate|new|into|as|to|in|add|produce|draft|write)\b[^.?!]{0,55}\b(?:files?|spreadsheet|sheet|workbook|doc|document|slides?|note|report|form|tasks?|folders?|event|meeting)\b/.test(destination) ||
      /\b(?:how (?:do|can|to|would)|what is (?:a|an)|explain how|write (?:the )?code)\b/.test(text))return null;
    if(/\b(?:line|bar|column|pie|scatter|area)?\s*(?:chart|graph|plot|visuali[sz]e|visuali[sz]ation|trendline)s?\b/.test(text) &&
      !/\b(?:explain|summari[sz]e|describe|read|analy[sz]e|review)\b.*\b(?:chart|graph)s?\b/.test(text))return /\b(?:bar|column)\b/.test(text)?'bar':'chart';
    if(/\b(?:tables?|tabulate|tabular|side[ -]by[ -]side|comparison matrix)\b/.test(text))return 'table';
    if(/\bcompare\b/.test(text) && /\bover (?:the (?:last |next )?)?\d+ (?:years?|months?|weeks?|days?)\b/.test(text))return 'chart';
    return null;
  }
  function markdown(rows){
    const lines=rows.map(row=>'| '+row.map(x=>String(x??'').replace(/\r?\n/g,' ').replaceAll('|','\\|')).join(' | ')+' |');
    lines.splice(1,0,'|'+rows[0].map(()=>' --- ').join('|')+'|');
    return lines.join('\n');
  }
  // A simple fixed-rate projection has an exact answer. Leave more complex
  // cash flows, compounding periods and assumptions to the connected model.
  function growth(prompt,kind){
    const text=prompt.toLowerCase().replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/\b(?:perecnt|perec[e]?nt|per[e]?c[e]?nt|per cent|percent)\b/g,'%');
    if(!kind || /[€£¥₹]|\b(?:eur|gbp|inr|yen|euros?|pounds?|rupees?)\b/.test(text) || !/\b(?:compound\w*|annual (?:growth|return|interest)|cagr)\b/.test(text) ||
       /\b(?:monthly|quarterly|daily|weekly|semi[- ]?annual(?:ly)?|continuous(?:ly)?|every|per month|start date|contributions?|deposits?|withdraw\w*|fees?|inflation|tax\w*|additional|payments?|contribute\w*|add|extra)\b/.test(text))return;
    const years=text.match(/\b(\d{1,3})[\s-]*(?:years?|yrs?)\b/);
    const base=text.match(/(?:\$\s*|\b(?:starting|start|initial|principal|invest(?:ing)?|of|on|from|with)\s+(?:(?:at|with|of)\s+)?\$?\s*|\b(?=[\d.]+\s*(?:k|m|b|million|thousand|billion)\b))(\d+(?:\.\d+)?)\s*(thousand|million|billion|k|m|b)?\b/);
    if(!years || !base || +years[1]<1 || +years[1]>100)return;
    const amount=+base[1]*(({k:1e3,thousand:1e3,m:1e6,million:1e6,b:1e9,billion:1e9})[base[2]] || 1);
    const rest=text.replace(years[0],' ').replace(base[0],' ');
    if(!amount || !rest.includes('%') || /\$|\b(?:million|billion|thousand)\b/.test(rest))return;
    if(/\b\d+(?:\.\d+)?\s*(?:years?|months?|days?|times?|k|b|m)\b/.test(rest))return;
    const rates=Array.from(rest.matchAll(/-?\d+(?:\.\d+)?/g),m=>Number(m[0]));
    if(!rates.length || rates.length>8 || rates.some(v=>v<=-100 || v>100) || new Set(rates).size!==rates.length)return;
    const values=Array.from({length:+years[1]+1},(_,t)=>rates.map(rate=>amount*(1+rate/100)**t));
    if(values.some(row=>row.some(v=>!Number.isFinite(v)||v>Number.MAX_SAFE_INTEGER)))return;
    if(values.length*rates.length>510)return;
    const title='Compound growth of '+compact(amount,'$')+' over '+years[1]+' years';
    const rows=[['Year',...rates.map(r=>r+'% annual return')],...values.map((row,i)=>[i,...row.map(v=>'$'+v.toFixed(2))])];
    return '**'+title+'**\n\n'+markdown(rows)+'\n\nAssumes annual compounding with no additional deposits or withdrawals.';
  }
  function fromSource(source){
    const data=source?.matrix || (source?.file?.type==='Sheet' && libraryPreviews.sheetPreviewValues(source.file,101,12));
    if(!data?.[0]?.length || data.length<2)return;
    const width=Math.min(12,data[0].length),count=Math.min(100,data.length-1,Math.floor(9500/(width*10)));
    const rows=data.slice(0,count+1).map(row=>Array.from({length:width},(_,i)=>String(row[i]??'').slice(0,160)));
    let output=markdown(rows);
    while(output.length>11200 && rows.length>2){rows.pop();output=markdown(rows);}
    return '**'+source.name+'**\n\n'+output+'\n\nShowing the first '+(rows.length-1)+' rows and '+width+' columns.';
  }

  const compact=(n,prefix='',suffix='')=>prefix+new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(n)+suffix;
  function number(value){
    const clean=value.trim().replaceAll(',','').replace(/^[€$£]/,'').replace(/%$/,'');
    return /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(clean) && Number.isFinite(+clean) && Math.abs(+clean)<=1e100?+clean:NaN;
  }
  function split(line){
    return line.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(v=>v.trim().replaceAll('\\|','|').replace(/^\*\*(.+)\*\*$/,'$1'));
  }
  function append(host,text,kind){
    // Ignore code fences, incomplete rows and oversized tables.
    const lines=text.split('\n');
    let start=0,fenced=false;
    for(let i=0;i<lines.length-2;i++){
      if(/^\s*```/.test(lines[i]))fenced=!fenced;
      if(fenced || !lines[i].includes('|') || !/^\s*\|?\s*:?-{2,}/.test(lines[i+1]))continue;
      const header=split(lines[i]),rules=split(lines[i+1]);
      if(header.length<2 || header.length>30 || header.length!==rules.length || !rules.every(v=>/^:?-{2,}:?$/.test(v)))continue;
      const data=[];
      let end=i+2;
      while(end<lines.length && lines[end].includes('|')){
        const row=split(lines[end]);
        if(row.length!==header.length)break;
        data.push(row);end++;
      }
      if(!data.length || data.length>300)continue;
      if(i>start)appendScoutText(host,lines.slice(start,i).join('\n').trimEnd());
      host.append(widget(header,data,kind));
      start=end;i=end-1;
    }
    if(start<lines.length)appendScoutText(host,lines.slice(start).join('\n'));
  }
  function widget(header,rows,kind){
    const root=element('span','','scout-data');
    const bar=element('span','','scout-data-tools'),body=element('span','','scout-data-body');
    const columns=header.slice(1).map((name,i)=>({name,values:rows.map(row=>number(row[i+1]))}));
    const numeric=columns.filter(c=>c.values.every(Number.isFinite));
    const canChart=numeric.length>0 && numeric.length<=8 && rows.length>1 && rows.length<=200;
    const values=rows.flatMap(row=>row.slice(1).filter((_,i)=>numeric.includes(columns[i])));
    const prefix=values[0]?.match(/^[€$£]/)?.[0] || '';
    const unitPrefix=values.every(v=>v.startsWith(prefix))?prefix:'';
    const unitSuffix=values.every(v=>v.endsWith('%'))?'%':'';
    const chronological=/^(?:year|date|month|day|quarter|week|time|period|age|hour|yr)s?\b/i.test(header[0]);
    let chart=canChart && numeric.length===columns.length && ['chart','bar'].includes(kind);
    const mode=kind==='bar' || !chronological && rows.some(r=>Number.isNaN(number(r[0])))?'bar':'line';
    const toggle=button('',()=>{chart=!chart;show();});
    const copy=button('Copy table',async()=>{
      try{await navigator.clipboard.writeText([header,...sorted].map(row=>row.join('\t')).join('\n'));copy.textContent='Copied';}
      catch{copy.textContent='Select cells to copy';}
      setTimeout(()=>copy.textContent='Copy table',1800);
    });
    if(canChart && numeric.length===columns.length)bar.append(toggle);
    bar.append(copy);
    root.append(bar,body);
    let sorted=rows,column=-1,dir=1;
    function table(){
      const sheet=element('table'),head=sheet.createTHead().insertRow(),records=sheet.createTBody();
      const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
      header.forEach((label,i)=>{
        const th=element('th');
        th.scope='col';
        const sort=button(label,()=>{
          dir=i===column?-dir:1;column=i;
          const numbers=rows.every(row=>Number.isFinite(number(row[i])));
          sorted=[...rows].sort((a,b)=>dir*(numbers?number(a[i])-number(b[i]):collator.compare(a[i],b[i])));
          paint();
        });
        sort.title='Sort by '+label;
        th.append(sort);head.append(th);
      });
      function paint(){
        for(const [i,th] of Array.from(head.cells).entries())th.setAttribute('aria-sort',i===column?(dir===1?'ascending':'descending'):'none');
        records.replaceChildren(...sorted.map(row=>{
          const tr=element('tr');
          for(const value of row)tr.append(element('td',value));
          return tr;
        }));
      }
      paint();
      body.replaceChildren(sheet);
    }
    function show(){
      toggle.textContent=chart?'View table':'View chart';
      body.classList.toggle('is-plot',chart);
      if(chart)plot(body,header[0],rows.map(r=>r[0]),numeric,mode,unitPrefix,unitSuffix);
      else table();
    }
    show();
    return root;
  }

  function plot(body,axis,labels,series,mode,unitPrefix,unitSuffix){
    const colors=['#4588ff','#f49236','#9669fa','#e354b8','#14b29d','#e2b637','#ef6767','#91a2ba'];
    const legend=element('span','','scout-plot-key'),area=element('span','','scout-plot-area');
    const tip=element('span','','scout-plot-tip');
    tip.hidden=true;
    const svg=(tag,attrs={})=>{
      const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
      return node;
    };
    const graph=svg('svg',{'aria-hidden':true});
    area.tabIndex=0;
    area.setAttribute('role','slider');
    area.setAttribute('aria-label',axis+' values');
    area.setAttribute('aria-valuemin','0');
    area.setAttribute('aria-valuemax',String(labels.length-1));
    area.append(graph,tip);
    body.replaceChildren(legend,area,element('span',axis,'scout-plot-axis'));
    const hidden=new Set();
    series.forEach(({name},i)=>{
      const control=button(name,()=>{
        if(hidden.has(i))hidden.delete(i);
        else if(hidden.size<series.length-1)hidden.add(i);
        control.setAttribute('aria-pressed',String(!hidden.has(i)));
        draw();
      });
      control.style.setProperty('--series',colors[i]);
      control.setAttribute('aria-pressed','true');
      legend.append(control);
    });
    let index=0,select,hover;
    function draw(){
      const w=area.clientWidth,h=area.clientHeight;
      if(!w || !h)return;
      graph.setAttribute('viewBox',[0,0,w,h].join(' '));
      graph.replaceChildren();tip.hidden=true;
      const shown=series.map((s,i)=>({...s,i})).filter(s=>!hidden.has(s.i));
      const all=shown.flatMap(s=>s.values);
      const lo=Math.min(0,...all),hi=Math.max(0,...all);
      const unit=10**Math.max(-100,Math.floor(Math.log10((hi-lo || 1)/5)));
      const step=[1,2,2.5,5,10].map(x=>x*unit).find(x=>x>=(hi-lo || 1)/5);
      const min=Math.floor(lo/step)*step,max=Math.ceil(hi/step)*step || (lo<0?0:step*5);
      const left=w<330?49:65,right=w-12,bottom=h-23,top=14;
      const spacing=(right-left)/(labels.length-(mode==='bar'?0:1));
      const x=i=>left+(i+(mode==='bar'?0.5:0))*spacing;
      const y=n=>bottom-(bottom-top)*(n-min)/(max-min);
      const text=(value,x,y,anchor)=>{
        const t=svg('text',{x,y,'text-anchor':anchor});t.textContent=value;graph.append(t);
      };
      for(let n=0;n<=10 && min+step*n<=max+step*.001;n++){
        const v=min+step*n;
        graph.append(svg('line',{x1:left,x2:right,y1:y(v),y2:y(v),class:'scout-plot-grid'}));
        text(compact(v,unitPrefix,unitSuffix),left-7,y(v)+4,'end');
      }
      const limit=Math.max(2,Math.floor((right-left)/Math.max(39,Math.min(94,Math.max(...labels.map(v=>v.length))*7+10))));
      const stride=Math.ceil((labels.length-1)/(limit-1));
      const ticks=[];
      for(let i=0;i<labels.length-1;i+=stride)ticks.push(i);
      if(ticks.length>1 && labels.length-1-ticks.at(-1)<stride*.7)ticks.pop();
      ticks.push(labels.length-1);
      for(const [i,k] of ticks.entries()){
        const name=labels[k];
        text(name.length>12?name.slice(0,10)+'…':name,x(k),h-5,i===ticks.length-1?'end':i===0?'start':'middle');
      }
      shown.forEach(({values,i},j)=>{
        if(mode==='bar'){
          const width=.78*spacing/shown.length;
          values.forEach((v,k)=>graph.append(svg('rect',{x:x(k)-spacing*.39+j*width,y:Math.min(y(0),y(v)),width:Math.max(.5,width*.92),height:Math.abs(y(v)-y(0)),rx:2,fill:colors[i]})));
        }else{
          const points=values.map((v,k)=>x(k)+','+y(v)).join(' ');
          graph.append(svg('polyline',{points,fill:'none',stroke:colors[i],'stroke-width':2.3,'stroke-linecap':'round','stroke-linejoin':'round'}));
          graph.append(svg('circle',{cx:right,cy:y(values.at(-1)),r:3,fill:colors[i]}));
        }
      });
      const marks=svg('g');
      graph.append(marks);
      select=(k,visible=true)=>{
        index=Math.max(0,Math.min(labels.length-1,k));
        const pos=x(index);
        const entries=shown.map(({i,name,values})=>{
          const row=element('span','');
          row.style.setProperty('--series',colors[i]);
          row.append(element('span',name),element('strong',compact(values[index],unitPrefix,unitSuffix)));
          return row;
        });
        tip.replaceChildren(element('strong',axis+' '+labels[index]),...entries);
        area.setAttribute('aria-valuenow',String(index));
        area.setAttribute('aria-valuetext',Array.from(tip.children,n=>n.innerText||n.textContent).join(', '));
        marks.replaceChildren();
        tip.hidden=!visible;
        if(!visible)return;
        marks.append(svg('line',{x1:pos,x2:pos,y1:top,y2:bottom,stroke:'currentColor',opacity:.45}));
        if(mode==='line')for(const {values,i} of shown)marks.append(svg('circle',{cx:pos,cy:y(values[index]),r:4.5,fill:colors[i],stroke:'var(--bg)','stroke-width':1.7}));
        tip.style.left=Math.max(4,Math.min(w-tip.offsetWidth-4,pos+tip.offsetWidth+16>w?pos-tip.offsetWidth-12:pos+12))+'px';
      };
      hover=event=>select(Math.round((event.clientX-graph.getBoundingClientRect().left-x(0))/spacing));
      select(index,false);
    }
    const resize=new ResizeObserver(draw);
    resize.observe(area);
    area.onpointermove=area.onpointerdown=event=>hover?.(event);
    area.onpointerleave=event=>{if(event.pointerType==='mouse')select?.(index,false);};
    area.onblur=()=>select?.(index,false);
    area.onkeydown=e=>{
      const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:labels.length-1,Escape:index};
      if(!Object.hasOwn(next,e.key))return;
      e.preventDefault();e.stopPropagation();select?.(next[e.key],e.key!=='Escape');
    };
  }
  return {intent,append,growth,fromSource,markdown};
})();
